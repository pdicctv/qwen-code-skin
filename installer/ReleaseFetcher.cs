using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

namespace QwenCodeSkinInstaller
{
    internal sealed class LatestInstaller
    {
        public string FilePath;
        public string ReleaseTag;
        public string Version;
    }

    /// <summary>
    /// Fetches the official installer from the latest stable GitHub Release.
    /// It uses the GitHub REST API (not github.com download URLs) so the
    /// optional online mode also works where the web host is blocked while the
    /// API and release-asset CDN are reachable.
    /// </summary>
    internal static class ReleaseFetcher
    {
        private const string LatestReleaseApi = "https://api.github.com/repos/pdicctv/qwen-code-skin/releases/latest";
        private const string InstallerFileName = "QwenCodeSkin-Setup.exe";
        private const int MaxRedirects = 6;
        private const long MaxReleaseJsonBytes = 2L * 1024L * 1024L;
        private const long MaxInstallerBytes = 64L * 1024L * 1024L;
        private const int ApiTimeoutMs = 30000;
        private const int ApiReadTimeoutMs = 30000;
        private const int DownloadHeaderTimeoutMs = 60000;
        private const int DownloadReadTimeoutMs = 120000;
        private const string UserAgent = "QwenCodeSkinInstaller";
        private static readonly object RequestGate = new object();
        private static HttpWebRequest _currentRequest;

        static ReleaseFetcher()
        {
            try
            {
                ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            }
            catch
            {
            }
        }

        internal static LatestInstaller FetchLatestInstaller(string workDir, Action<string> status, Action<int> progress)
        {
            return FetchLatestInstaller(workDir, status, progress, CancellationToken.None);
        }

        internal static LatestInstaller FetchLatestInstaller(string workDir, Action<string> status, Action<int> progress, CancellationToken cancellationToken)
        {
            try
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (String.IsNullOrEmpty(workDir) || !Directory.Exists(workDir))
                {
                    throw new InvalidOperationException("临时工作目录无效，已中止在线获取。");
                }
                string destination = Path.Combine(workDir, InstallerFileName);
                if (File.Exists(destination))
                {
                    throw new InvalidOperationException("临时工作目录中已经存在同名安装器，已中止。");
                }

                Report(status, "正在读取 GitHub 最新 Release 信息…");
                byte[] releaseJsonBytes = DownloadBytes(
                    new Uri(LatestReleaseApi),
                    "application/vnd.github+json",
                    MaxReleaseJsonBytes,
                    ApiTimeoutMs,
                    ApiReadTimeoutMs,
                    cancellationToken);
                cancellationToken.ThrowIfCancellationRequested();
                string releaseJson = Encoding.UTF8.GetString(releaseJsonBytes);

                string tag;
                string assetUrl;
                long assetSize;
                string digest;
                FindInstallerAsset(releaseJson, out tag, out assetUrl, out assetSize, out digest);
                cancellationToken.ThrowIfCancellationRequested();
                if (assetSize <= 0 || assetSize > MaxInstallerBytes)
                {
                    throw new InvalidOperationException("最新安装器的文件大小异常，已中止在线获取。");
                }

                Report(status, "正在下载最新版安装器（" + tag + "）…");
                try
                {
                    DownloadToFile(new Uri(assetUrl), destination, assetSize, progress, cancellationToken);
                    cancellationToken.ThrowIfCancellationRequested();
                    Report(status, "下载完成，正在校验 SHA-256…");
                    string actual = ComputeSha256Hex(destination);
                    cancellationToken.ThrowIfCancellationRequested();
                    if (!String.Equals(actual, digest, StringComparison.OrdinalIgnoreCase))
                    {
                        throw new InvalidOperationException("SHA-256 校验失败：下载的安装器与 GitHub Release 摘要不一致，已中止。");
                    }
                    string version = ReadInstallerVersion(destination);
                    cancellationToken.ThrowIfCancellationRequested();
                    return new LatestInstaller { FilePath = destination, ReleaseTag = tag, Version = version };
                }
                catch
                {
                    TryDelete(destination);
                    throw;
                }
            }
            finally
            {
                ClearCurrentRequest();
            }
        }

        private static void FindInstallerAsset(string json, out string tag, out string assetUrl, out long assetSize, out string digest)
        {
            tag = "";
            assetUrl = "";
            assetSize = 0;
            digest = "";

            object rootObject;
            try
            {
                JavaScriptSerializer serializer = new JavaScriptSerializer();
                serializer.MaxJsonLength = (int)MaxReleaseJsonBytes;
                rootObject = serializer.DeserializeObject(json);
            }
            catch
            {
                throw new InvalidOperationException("GitHub API 返回的 Release 信息无法解析，已中止在线获取。");
            }
            Dictionary<string, object> root = rootObject as Dictionary<string, object>;
            if (root == null)
            {
                throw new InvalidOperationException("GitHub API 返回的 Release 信息格式不正确，已中止在线获取。");
            }
            tag = GetString(root, "tag_name");
            if (String.IsNullOrEmpty(tag))
            {
                throw new InvalidOperationException("GitHub API 返回的最新 Release 缺少版本标签，已中止在线获取。");
            }
            if (GetBool(root, "draft") || GetBool(root, "prerelease"))
            {
                throw new InvalidOperationException("GitHub 最新 Release 处于草稿或预发布状态，已中止在线获取。");
            }

            object assetsObject;
            root.TryGetValue("assets", out assetsObject);
            object[] assets = assetsObject as object[];
            if (assets == null)
            {
                throw new InvalidOperationException("GitHub API 返回的最新 Release 缺少资产列表，已中止在线获取。");
            }
            foreach (object entry in assets)
            {
                Dictionary<string, object> asset = entry as Dictionary<string, object>;
                if (asset == null) continue;
                string name = GetString(asset, "name");
                if (!String.Equals(name, InstallerFileName, StringComparison.OrdinalIgnoreCase)) continue;
                string state = GetString(asset, "state");
                if (!String.Equals(state, "uploaded", StringComparison.OrdinalIgnoreCase)) continue;

                assetUrl = GetString(asset, "url");
                if (String.IsNullOrEmpty(assetUrl))
                {
                    throw new InvalidOperationException("GitHub Release 中的安装器资产缺少下载地址，已中止在线获取。");
                }
                object sizeObject;
                if (!asset.TryGetValue("size", out sizeObject) || sizeObject == null)
                {
                    throw new InvalidOperationException("GitHub Release 中的安装器资产缺少文件大小，已中止在线获取。");
                }
                try
                {
                    assetSize = Convert.ToInt64(sizeObject, CultureInfo.InvariantCulture);
                }
                catch
                {
                    throw new InvalidOperationException("GitHub Release 中的安装器资产大小无效，已中止在线获取。");
                }
                string rawDigest = GetString(asset, "digest");
                Match digestMatch = Regex.Match(rawDigest ?? "", "^sha256:([0-9a-fA-F]{64})$", RegexOptions.CultureInvariant);
                if (!digestMatch.Success)
                {
                    throw new InvalidOperationException("最新 Release 的安装器未提供有效的 SHA-256 摘要，无法校验，已中止在线获取。");
                }
                digest = digestMatch.Groups[1].Value;
                return;
            }
            throw new InvalidOperationException("最新 Release 中没有找到 " + InstallerFileName + "，已中止在线获取。");
        }

        private static string GetString(Dictionary<string, object> map, string key)
        {
            object value;
            if (!map.TryGetValue(key, out value) || value == null) return "";
            return Convert.ToString(value, CultureInfo.InvariantCulture);
        }

        private static bool GetBool(Dictionary<string, object> map, string key)
        {
            object value;
            if (!map.TryGetValue(key, out value) || value == null) return false;
            try { return Convert.ToBoolean(value, CultureInfo.InvariantCulture); }
            catch { return false; }
        }

        private static byte[] DownloadBytes(Uri uri, string accept, long maxBytes, int headerTimeoutMs, int readTimeoutMs, CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            using (HttpWebResponse response = OpenResponse(uri, accept, headerTimeoutMs, readTimeoutMs, cancellationToken))
            using (Stream input = response.GetResponseStream())
            {
                if (input == null) throw new InvalidOperationException("GitHub 返回了空响应，已中止在线获取。");
                if (response.ContentLength > maxBytes) throw new InvalidOperationException("GitHub 返回的 Release 信息过大，已中止在线获取。");
                using (MemoryStream output = new MemoryStream())
                {
                    byte[] buffer = new byte[8192];
                    long total = 0;
                    try
                    {
                        while (true)
                        {
                            cancellationToken.ThrowIfCancellationRequested();
                            int read = input.Read(buffer, 0, buffer.Length);
                            if (read <= 0) break;
                            total += read;
                            if (total > maxBytes)
                            {
                                throw new InvalidOperationException("GitHub 返回的 Release 信息过大，已中止在线获取。");
                            }
                            output.Write(buffer, 0, read);
                        }
                    }
                    catch (OperationCanceledException)
                    {
                        throw;
                    }
                    catch (IOException ex)
                    {
                        if (cancellationToken.IsCancellationRequested) throw new OperationCanceledException("在线获取已取消。", ex, cancellationToken);
                        throw new InvalidOperationException("从 GitHub 读取 Release 信息失败，已中止在线获取。", ex);
                    }
                    catch (WebException ex)
                    {
                        if (cancellationToken.IsCancellationRequested) throw new OperationCanceledException("在线获取已取消。", ex, cancellationToken);
                        throw new InvalidOperationException(DescribeWebException(ex), ex);
                    }
                    cancellationToken.ThrowIfCancellationRequested();
                    return output.ToArray();
                }
            }
        }

        private static void DownloadToFile(Uri uri, string destination, long expectedSize, Action<int> progress, CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            using (HttpWebResponse response = OpenResponse(uri, "application/octet-stream", DownloadHeaderTimeoutMs, DownloadReadTimeoutMs, cancellationToken))
            using (Stream input = response.GetResponseStream())
            {
                if (input == null) throw new InvalidOperationException("GitHub 返回了空响应，已中止在线获取。");
                if (response.ContentLength > 0 && response.ContentLength != expectedSize)
                {
                    throw new InvalidOperationException("GitHub 返回的安装器大小与 Release 记录不一致，已中止在线获取。");
                }
                cancellationToken.ThrowIfCancellationRequested();
                using (FileStream output = new FileStream(destination, FileMode.CreateNew, FileAccess.Write, FileShare.None, 65536, FileOptions.SequentialScan))
                {
                    byte[] buffer = new byte[65536];
                    long total = 0;
                    int lastPercent = -1;
                    ReportProgress(progress, 0);
                    try
                    {
                        while (true)
                        {
                            cancellationToken.ThrowIfCancellationRequested();
                            int read = input.Read(buffer, 0, buffer.Length);
                            if (read <= 0) break;
                            total += read;
                            if (total > expectedSize || total > MaxInstallerBytes)
                            {
                                throw new InvalidOperationException("下载内容超过预期大小，已中止在线获取。");
                            }
                            output.Write(buffer, 0, read);
                            int percent = (int)Math.Min(100L, (total * 100L) / expectedSize);
                            if (percent != lastPercent)
                            {
                                lastPercent = percent;
                                ReportProgress(progress, percent);
                            }
                        }
                    }
                    catch (OperationCanceledException)
                    {
                        throw;
                    }
                    catch (IOException ex)
                    {
                        if (cancellationToken.IsCancellationRequested) throw new OperationCanceledException("在线获取已取消。", ex, cancellationToken);
                        throw new InvalidOperationException("下载安装器时读取数据失败，已中止在线获取。", ex);
                    }
                    catch (WebException ex)
                    {
                        if (cancellationToken.IsCancellationRequested) throw new OperationCanceledException("在线获取已取消。", ex, cancellationToken);
                        throw new InvalidOperationException("下载安装器时读取数据失败，已中止在线获取。", ex);
                    }
                    if (total != expectedSize)
                    {
                        throw new InvalidOperationException("下载的安装器大小与 GitHub Release 记录不一致，已中止在线获取。");
                    }
                    cancellationToken.ThrowIfCancellationRequested();
                    output.Flush();
                }
            }
            cancellationToken.ThrowIfCancellationRequested();
            ReportProgress(progress, 100);
        }

        private static HttpWebResponse OpenResponse(Uri uri, string accept, int headerTimeoutMs, int readTimeoutMs, CancellationToken cancellationToken)
        {
            Uri current = uri;
            for (int redirect = 0; redirect <= MaxRedirects; redirect++)
            {
                cancellationToken.ThrowIfCancellationRequested();
                ValidateOfficialUri(current);
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(current);
                request.Method = "GET";
                request.AllowAutoRedirect = false;
                request.Timeout = headerTimeoutMs;
                request.ReadWriteTimeout = readTimeoutMs;
                request.UserAgent = UserAgent;
                request.Accept = accept;
                if (String.Equals(current.Host, "api.github.com", StringComparison.OrdinalIgnoreCase))
                {
                    request.Headers["X-GitHub-Api-Version"] = "2022-11-28";
                }
                lock (RequestGate)
                {
                    _currentRequest = request;
                }
                cancellationToken.ThrowIfCancellationRequested();

                HttpWebResponse response = null;
                try
                {
                    response = (HttpWebResponse)request.GetResponse();
                }
                catch (WebException ex)
                {
                    if (cancellationToken.IsCancellationRequested)
                    {
                        throw new OperationCanceledException("在线获取已取消。", ex, cancellationToken);
                    }
                    response = ex.Response as HttpWebResponse;
                    if (response == null)
                    {
                        throw new InvalidOperationException(DescribeWebException(ex));
                    }
                }

                try
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    int code = (int)response.StatusCode;
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308)
                    {
                        string location = response.Headers["Location"];
                        if (String.IsNullOrEmpty(location))
                        {
                            throw new InvalidOperationException("GitHub 返回了缺少地址的重定向，已中止在线获取。");
                        }
                        Uri next;
                        if (!Uri.TryCreate(current, location, out next))
                        {
                            throw new InvalidOperationException("GitHub 返回了无效的重定向地址，已中止在线获取。");
                        }
                        response.Close();
                        response = null;
                        current = next;
                        continue;
                    }
                    if (code != 200)
                    {
                        throw new InvalidOperationException(DescribeHttpStatus(response));
                    }
                    HttpWebResponse result = response;
                    response = null;
                    return result;
                }
                finally
                {
                    if (response != null) response.Close();
                }
            }
            throw new InvalidOperationException("GitHub 返回了过多的重定向，已中止在线获取。");
        }

        internal static void AbortCurrentRequest()
        {
            HttpWebRequest request;
            lock (RequestGate)
            {
                request = _currentRequest;
            }
            if (request == null) return;
            try
            {
                request.Abort();
            }
            catch
            {
            }
        }

        private static void ClearCurrentRequest()
        {
            lock (RequestGate)
            {
                _currentRequest = null;
            }
        }

        private static void ValidateOfficialUri(Uri uri)
        {
            if (uri == null || !uri.IsAbsoluteUri)
            {
                throw new InvalidOperationException("在线获取地址无效，已中止。");
            }
            if (!String.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("在线获取只允许 HTTPS 地址，已中止。");
            }
            if (!String.IsNullOrEmpty(uri.UserInfo) || !uri.IsDefaultPort)
            {
                throw new InvalidOperationException("在线获取地址包含不允许的凭据或端口，已中止。");
            }
            string host = uri.Host;
            bool allowed = String.Equals(host, "api.github.com", StringComparison.OrdinalIgnoreCase)
                || String.Equals(host, "github.com", StringComparison.OrdinalIgnoreCase)
                || String.Equals(host, "githubusercontent.com", StringComparison.OrdinalIgnoreCase)
                || host.EndsWith(".githubusercontent.com", StringComparison.OrdinalIgnoreCase);
            if (!allowed)
            {
                throw new InvalidOperationException("在线获取只允许访问 GitHub 官方域名，已中止。");
            }
        }

        private static string DescribeHttpStatus(HttpWebResponse response)
        {
            int code = (int)response.StatusCode;
            if (code == 403)
            {
                string remaining = response.Headers["X-RateLimit-Remaining"];
                if (String.Equals(remaining, "0", StringComparison.Ordinal))
                {
                    return "GitHub API 的未登录访问已达到当前网络的速率限制（HTTP 403）。请稍后重试，或使用离线安装。";
                }
                return "GitHub 拒绝了请求（HTTP 403）。请稍后重试，或使用离线安装。";
            }
            if (code == 404)
            {
                return "GitHub 最新 Release 中找不到所需的在线安装内容（HTTP 404）。请稍后重试，或使用离线安装。";
            }
            return "GitHub 返回 HTTP " + code.ToString(CultureInfo.InvariantCulture) + "，无法完成在线获取。请稍后重试，或使用离线安装。";
        }

        private static string DescribeWebException(WebException ex)
        {
            if (ex.Status == WebExceptionStatus.Timeout)
            {
                return "连接 GitHub 超时。请检查网络，或使用离线安装。";
            }
            if (ex.Status == WebExceptionStatus.NameResolutionFailure || ex.Status == WebExceptionStatus.ProxyNameResolutionFailure)
            {
                return "无法解析 GitHub 域名。请检查网络，或使用离线安装。";
            }
            if (ex.Status == WebExceptionStatus.ConnectFailure)
            {
                return "无法连接 GitHub。请检查网络，或使用离线安装。";
            }
            if (ex.Status == WebExceptionStatus.TrustFailure || ex.Status == WebExceptionStatus.SecureChannelFailure)
            {
                return "无法与 GitHub 建立受信任的 HTTPS 连接，已中止在线获取。";
            }
            return "无法从 GitHub 获取最新版安装器（" + ex.Message + "）。请稍后重试，或使用离线安装。";
        }

        private static string ComputeSha256Hex(string path)
        {
            using (FileStream input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (SHA256 sha = SHA256.Create())
            {
                return BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "").ToLowerInvariant();
            }
        }

        private static string ReadInstallerVersion(string path)
        {
            try
            {
                FileVersionInfo info = FileVersionInfo.GetVersionInfo(path);
                if (!String.IsNullOrEmpty(info.ProductVersion)) return info.ProductVersion;
                if (!String.IsNullOrEmpty(info.FileVersion)) return info.FileVersion;
            }
            catch
            {
            }
            return "";
        }

        private static void Report(Action<string> status, string message)
        {
            if (status == null) return;
            try { status(message); }
            catch { }
        }

        private static void ReportProgress(Action<int> progress, int percent)
        {
            if (progress == null) return;
            try { progress(percent); }
            catch { }
        }

        private static void TryDelete(string path)
        {
            try
            {
                if (File.Exists(path)) File.Delete(path);
            }
            catch
            {
            }
        }
    }
}
