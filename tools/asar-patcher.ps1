#Requires -Version 5.1
<#
.SYNOPSIS
  Zero-dependency pure Windows .NET ASAR patcher for Bilibili PC Client.
  Requires NO Node.js, NO Python, NO external binaries — uses Windows built-in .NET Framework 4.x.
#>
param(
  [ValidateSet("patch", "restore")]
  [string]$Mode = "patch",
  [string]$ResourceDir = (Join-Path $env:APPDATA "bilibili\resource"),
  [string]$SrcDir = (Join-Path (Split-Path -Parent $PSScriptRoot) "src")
)

$ErrorActionPreference = "Stop"

$csCode = @'
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

public static class BiliAsarPatcher
{
    private const int BlockSize = 4 * 1024 * 1024;

    private class Chunk
    {
        public bool IsBuffer;
        public byte[] Data;
        public long OrigOffset;
        public long Size;
    }

    private static string Md5Hex(string input)
    {
        using (var md5 = MD5.Create())
        {
            byte[] hash = md5.ComputeHash(Encoding.UTF8.GetBytes(input));
            var sb = new StringBuilder(hash.Length * 2);
            foreach (byte b in hash) sb.Append(b.ToString("x2"));
            return sb.ToString();
        }
    }

    private static string Sha256Hex(byte[] data, int offset, int count)
    {
        using (var sha = SHA256.Create())
        {
            byte[] hash = sha.ComputeHash(data, offset, count);
            var sb = new StringBuilder(hash.Length * 2);
            foreach (byte b in hash) sb.Append(b.ToString("x2"));
            return sb.ToString();
        }
    }

    private static Dictionary<string, object> ComputeIntegrity(byte[] buf)
    {
        string fullHash = Sha256Hex(buf, 0, buf.Length);
        var blocks = new List<string>();
        if (buf.Length == 0)
        {
            blocks.Add(fullHash);
        }
        else
        {
            for (int off = 0; off < buf.Length; off += BlockSize)
            {
                int len = Math.Min(BlockSize, buf.Length - off);
                blocks.Add(Sha256Hex(buf, off, len));
            }
        }
        return new Dictionary<string, object>
        {
            { "algorithm", "SHA256" },
            { "hash", fullHash },
            { "blockSize", BlockSize },
            { "blocks", blocks }
        };
    }

    private static JavaScriptSerializer CreateSerializer()
    {
        return new JavaScriptSerializer
        {
            MaxJsonLength = int.MaxValue,
            RecursionLimit = 256
        };
    }

    private static void ReadAsarHeader(FileStream fs, out Dictionary<string, object> header, out long dataBaseOffset)
    {
        byte[] prefix = new byte[16];
        fs.Seek(0, SeekOrigin.Begin);
        int read = fs.Read(prefix, 0, 16);
        if (read < 16) throw new InvalidDataException("Invalid ASAR file (truncated header).");

        uint headerPickleSize = BitConverter.ToUInt32(prefix, 4);
        uint headerStrLen = BitConverter.ToUInt32(prefix, 12);

        byte[] headerBuf = new byte[headerStrLen];
        int total = 0;
        while (total < (int)headerStrLen)
        {
            int n = fs.Read(headerBuf, total, (int)headerStrLen - total);
            if (n <= 0) throw new InvalidDataException("Invalid ASAR file (truncated header JSON).");
            total += n;
        }

        string json = Encoding.UTF8.GetString(headerBuf);
        header = CreateSerializer().Deserialize<Dictionary<string, object>>(json);
        dataBaseOffset = 8L + headerPickleSize;
    }

    private static Dictionary<string, object> GetFileNode(Dictionary<string, object> root, string relPath)
    {
        string[] parts = relPath.Split(new[] { '/' }, StringSplitOptions.RemoveEmptyEntries);
        Dictionary<string, object> cur = root;
        foreach (string part in parts)
        {
            object filesObj;
            if (cur == null || !cur.TryGetValue("files", out filesObj)) return null;
            var files = filesObj as Dictionary<string, object>;
            object nextObj;
            if (files == null || !files.TryGetValue(part, out nextObj)) return null;
            cur = nextObj as Dictionary<string, object>;
        }
        return cur;
    }

    private static void SetFileNode(Dictionary<string, object> root, string relPath, Dictionary<string, object> nodeObj)
    {
        string[] parts = relPath.Split(new[] { '/' }, StringSplitOptions.RemoveEmptyEntries);
        Dictionary<string, object> cur = root;
        for (int i = 0; i < parts.Length - 1; i++)
        {
            object filesObj;
            if (!cur.TryGetValue("files", out filesObj) || !(filesObj is Dictionary<string, object>))
            {
                filesObj = new Dictionary<string, object>();
                cur["files"] = filesObj;
            }
            var files = (Dictionary<string, object>)filesObj;
            object nextObj;
            if (!files.TryGetValue(parts[i], out nextObj) || !(nextObj is Dictionary<string, object>))
            {
                nextObj = new Dictionary<string, object> { { "files", new Dictionary<string, object>() } };
                files[parts[i]] = nextObj;
            }
            cur = (Dictionary<string, object>)nextObj;
        }
        object leafFilesObj;
        if (!cur.TryGetValue("files", out leafFilesObj) || !(leafFilesObj is Dictionary<string, object>))
        {
            leafFilesObj = new Dictionary<string, object>();
            cur["files"] = leafFilesObj;
        }
        ((Dictionary<string, object>)leafFilesObj)[parts[parts.Length - 1]] = nodeObj;
    }

    private static byte[] ReadEntryBytes(FileStream fs, long dataBaseOffset, Dictionary<string, object> node)
    {
        long size = Convert.ToInt64(node["size"]);
        long offset = long.Parse(Convert.ToString(node["offset"]));
        byte[] buf = new byte[size];
        fs.Seek(dataBaseOffset + offset, SeekOrigin.Begin);
        int total = 0;
        while (total < buf.Length)
        {
            int n = fs.Read(buf, total, buf.Length - total);
            if (n <= 0) throw new EndOfStreamException("Unexpected EOF while reading ASAR entry.");
            total += n;
        }
        return buf;
    }

    private static Dictionary<string, object> RebuildTree(
        Dictionary<string, object> node,
        long dataBaseOffset,
        List<Chunk> chunks,
        ref long newOffset)
    {
        object filesObj;
        if (node.TryGetValue("files", out filesObj) && filesObj is Dictionary<string, object>)
        {
            var inFiles = (Dictionary<string, object>)filesObj;
            var outFiles = new Dictionary<string, object>(inFiles.Count);
            foreach (var kv in inFiles)
            {
                outFiles[kv.Key] = RebuildTree((Dictionary<string, object>)kv.Value, dataBaseOffset, chunks, ref newOffset);
            }
            return new Dictionary<string, object> { { "files", outFiles } };
        }

        if ((node.ContainsKey("unpacked") && Convert.ToBoolean(node["unpacked"])) || node.ContainsKey("link"))
        {
            return new Dictionary<string, object>(node);
        }

        object repObj;
        if (node.TryGetValue("__replacement", out repObj) && repObj is byte[])
        {
            byte[] buf = (byte[])repObj;
            var entry = new Dictionary<string, object>
            {
                { "size", buf.Length },
                { "offset", newOffset.ToString() },
                { "integrity", ComputeIntegrity(buf) }
            };
            chunks.Add(new Chunk { IsBuffer = true, Data = buf, Size = buf.Length });
            newOffset += buf.Length;
            return entry;
        }

        long size = Convert.ToInt64(node["size"]);
        long origOff = long.Parse(Convert.ToString(node["offset"]));
        var copyEntry = new Dictionary<string, object>
        {
            { "size", size },
            { "offset", newOffset.ToString() }
        };
        object execObj;
        if (node.TryGetValue("executable", out execObj) && Convert.ToBoolean(execObj))
        {
            copyEntry["executable"] = true;
        }
        object integObj;
        if (node.TryGetValue("integrity", out integObj) && integObj != null)
        {
            copyEntry["integrity"] = integObj;
        }
        chunks.Add(new Chunk { IsBuffer = false, OrigOffset = dataBaseOffset + origOff, Size = size });
        newOffset += size;
        return copyEntry;
    }

    private static void WriteAsar(string sourceAsar, string outPath, Dictionary<string, byte[]> replacements)
    {
        string tmpOut = outPath + ".tmp";
        using (var inFs = new FileStream(sourceAsar, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            Dictionary<string, object> header;
            long dataBaseOffset;
            ReadAsarHeader(inFs, out header, out dataBaseOffset);

            foreach (var kv in replacements)
            {
                SetFileNode(header, kv.Key, new Dictionary<string, object>
                {
                    { "__replacement", kv.Value },
                    { "size", kv.Value.Length }
                });
            }

            var chunks = new List<Chunk>();
            long newOffset = 0;
            var newHeader = RebuildTree(header, dataBaseOffset, chunks, ref newOffset);

            string headerJson = CreateSerializer().Serialize(newHeader);
            byte[] headerJsonBuf = Encoding.UTF8.GetBytes(headerJson);

            int padLen = (4 - (headerJsonBuf.Length % 4)) % 4;
            int headerStrPaddedLen = headerJsonBuf.Length + padLen;
            uint innerPayloadSize = (uint)(4 + headerStrPaddedLen);
            uint outerPickleSize = (uint)(4 + innerPayloadSize);

            byte[] prefix = new byte[16];
            Array.Copy(BitConverter.GetBytes((uint)4), 0, prefix, 0, 4);
            Array.Copy(BitConverter.GetBytes(outerPickleSize), 0, prefix, 4, 4);
            Array.Copy(BitConverter.GetBytes(innerPayloadSize), 0, prefix, 8, 4);
            Array.Copy(BitConverter.GetBytes((uint)headerJsonBuf.Length), 0, prefix, 12, 4);

            using (var outFs = new FileStream(tmpOut, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                outFs.Write(prefix, 0, 16);
                outFs.Write(headerJsonBuf, 0, headerJsonBuf.Length);
                if (padLen > 0) outFs.Write(new byte[padLen], 0, padLen);

                byte[] copyBuf = new byte[1024 * 1024];
                foreach (var ch in chunks)
                {
                    if (ch.IsBuffer)
                    {
                        if (ch.Data.Length > 0) outFs.Write(ch.Data, 0, ch.Data.Length);
                    }
                    else
                    {
                        long remaining = ch.Size;
                        long readPos = ch.OrigOffset;
                        inFs.Seek(readPos, SeekOrigin.Begin);
                        while (remaining > 0)
                        {
                            int toRead = (int)Math.Min(remaining, copyBuf.Length);
                            int n = inFs.Read(copyBuf, 0, toRead);
                            if (n <= 0) throw new EndOfStreamException("Unexpected EOF while copying ASAR payload.");
                            outFs.Write(copyBuf, 0, n);
                            remaining -= n;
                        }
                    }
                }
            }
        }

        if (File.Exists(outPath)) File.Delete(outPath);
        File.Move(tmpOut, outPath);
    }

    public static void Run(string mode, string resourceDir, string srcDir)
    {
        string versionFile = Path.Combine(resourceDir, ".version");
        if (!File.Exists(versionFile))
        {
            throw new FileNotFoundException("找不到 B 站版本文件（请先正常启动一次原版哔哩哔哩 PC 客户端）: " + versionFile);
        }

        string version = File.ReadAllText(versionFile, Encoding.UTF8).Trim();
        string hashName = Md5Hex(version).Substring(0, 16);
        string asarPath = Path.Combine(resourceDir, hashName + ".asar");
        string bakPath = Path.Combine(resourceDir, hashName + ".asar.bak");

        if (!File.Exists(asarPath))
        {
            throw new FileNotFoundException("找不到热更新包: " + asarPath + " (version=" + version + ")");
        }

        if (string.Equals(mode, "restore", StringComparison.OrdinalIgnoreCase))
        {
            if (!File.Exists(bakPath))
            {
                throw new FileNotFoundException("找不到原始备份文件: " + bakPath);
            }
            File.Copy(bakPath, asarPath, true);
            Console.WriteLine("[Restore] 已从原始备份恢复: " + asarPath);
            return;
        }

        if (!File.Exists(bakPath))
        {
            File.Copy(asarPath, bakPath, false);
            Console.WriteLine("[Backup] 已备份原版 ASAR -> " + bakPath);
        }
        else
        {
            Console.WriteLine("[Backup] 保留已有原始备份 -> " + bakPath);
        }

        string playerEntryRel, indexEntryRel, origPlayerJs, origIndexJs;
        using (var fs = new FileStream(bakPath, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            Dictionary<string, object> header;
            long dataBaseOffset;
            ReadAsarHeader(fs, out header, out dataBaseOffset);

            var playerHtmlNode = GetFileNode(header, "render/player.html");
            var indexHtmlNode = GetFileNode(header, "render/index.html");
            if (playerHtmlNode == null || indexHtmlNode == null)
            {
                throw new InvalidDataException("ASAR 结构不符合预期（缺少 render/player.html 或 render/index.html）");
            }

            string origPlayerHtml = Encoding.UTF8.GetString(ReadEntryBytes(fs, dataBaseOffset, playerHtmlNode));
            string origIndexHtml = Encoding.UTF8.GetString(ReadEntryBytes(fs, dataBaseOffset, indexHtmlNode));

            var rx = new Regex("<script\\s+type=\"module\"[^>]*\\ssrc=\"\\./(assets/[^\"]+\\.js)\"", RegexOptions.IgnoreCase);
            var pm = rx.Match(origPlayerHtml);
            var im = rx.Match(origIndexHtml);
            if (!pm.Success || !im.Success)
            {
                throw new InvalidDataException("无法从 player.html / index.html 解析入口 JS 文件名");
            }

            playerEntryRel = "render/" + pm.Groups[1].Value;
            indexEntryRel = "render/" + im.Groups[1].Value;

            var playerEntryNode = GetFileNode(header, playerEntryRel);
            var indexEntryNode = GetFileNode(header, indexEntryRel);
            if (playerEntryNode == null || indexEntryNode == null)
            {
                throw new InvalidDataException("入口 JS 不存在于 ASAR: " + playerEntryRel + " / " + indexEntryRel);
            }

            origPlayerJs = Encoding.UTF8.GetString(ReadEntryBytes(fs, dataBaseOffset, playerEntryNode));
            origIndexJs = Encoding.UTF8.GetString(ReadEntryBytes(fs, dataBaseOffset, indexEntryNode));
        }

        byte[] sharedJs = File.ReadAllBytes(Path.Combine(srcDir, "bili-pc-sb-shared.js"));
        byte[] purifyJs = File.ReadAllBytes(Path.Combine(srcDir, "bili-pc-purify.js"));
        byte[] settingsJs = File.ReadAllBytes(Path.Combine(srcDir, "bili-pc-settings.js"));
        byte[] sbJs = File.ReadAllBytes(Path.Combine(srcDir, "bili-pc-sponsorblock.js"));

        string playerHeader = "import\"./bili-pc-purify.js\";import\"./bili-pc-sponsorblock.js\";\n";
        string indexHeader = "import\"./bili-pc-purify.js\";import\"./bili-pc-settings.js\";import\"./bili-pc-sponsorblock.js\";\n";

        string patchedPlayerJs = origPlayerJs.Contains("./bili-pc-sponsorblock.js") ? origPlayerJs : (playerHeader + origPlayerJs);
        string patchedIndexJs = origIndexJs.Contains("./bili-pc-settings.js") ? origIndexJs : (indexHeader + origIndexJs);

        var replacements = new Dictionary<string, byte[]>
        {
            { "render/assets/bili-pc-sb-shared.js", sharedJs },
            { "render/assets/bili-pc-purify.js", purifyJs },
            { "render/assets/bili-pc-settings.js", settingsJs },
            { "render/assets/bili-pc-sponsorblock.js", sbJs },
            { playerEntryRel, Encoding.UTF8.GetBytes(patchedPlayerJs) },
            { indexEntryRel, Encoding.UTF8.GetBytes(patchedIndexJs) }
        };

        Console.WriteLine("[Patch] 动态定位入口: " + playerEntryRel + " & " + indexEntryRel);
        Console.WriteLine("[Patch] 保持 main/**/*.js、render/*.html、.appkey 零修改 (100% 通过原生自检)");
        Console.WriteLine("[Patch] 正在写入修补后的 ASAR (v" + version + " -> " + hashName + ".asar)...");
        WriteAsar(bakPath, asarPath, replacements);
        double mb = new FileInfo(asarPath).Length / 1024.0 / 1024.0;
        Console.WriteLine("[Patch] 写入完成！大小: " + mb.ToString("F2") + " MB");
    }
}
'@

if (-not ("BiliAsarPatcher" -as [type])) {
  Add-Type -TypeDefinition $csCode -ReferencedAssemblies @("System.Web.Extensions")
}

[BiliAsarPatcher]::Run($Mode, $ResourceDir, $SrcDir)
