using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Qwen Code Skin Installer")]
[assembly: AssemblyDescription("千问大小姐 · Qwen Code 桌面换肤安装器")]
[assembly: AssemblyProduct("Qwen Code Skin Installer")]
[assembly: AssemblyCompany("pdicctv (community project)")]
[assembly: AssemblyCopyright("非官方社区项目")]
[assembly: AssemblyVersion("2.0.3.0")]
[assembly: AssemblyFileVersion("2.0.3.0")]

namespace QwenCodeSkinInstaller
{
    internal enum ProgressKind
    {
        Determinate,
        Marquee
    }

    internal static class UiPalette
    {
        public static readonly Color Bg = Color.FromArgb(27, 19, 36);
        public static readonly Color HeaderLeft = Color.FromArgb(36, 20, 47);
        public static readonly Color HeaderRight = Color.FromArgb(92, 42, 82);
        public static readonly Color Panel = Color.FromArgb(43, 32, 55);
        public static readonly Color Text = Color.FromArgb(246, 234, 244);
        public static readonly Color Muted = Color.FromArgb(191, 172, 198);
        public static readonly Color Accent = Color.FromArgb(245, 143, 171);
        public static readonly Color AccentHover = Color.FromArgb(255, 168, 194);
        public static readonly Color AccentPressed = Color.FromArgb(224, 122, 155);
        public static readonly Color Good = Color.FromArgb(143, 227, 168);
        public static readonly Color Bad = Color.FromArgb(255, 146, 160);
        public static readonly Color LogBg = Color.FromArgb(18, 12, 25);
        public static readonly Color SecondaryFill = Color.FromArgb(44, 32, 57);
        public static readonly Color SecondaryHover = Color.FromArgb(56, 41, 72);
        public static readonly Color SecondaryPressed = Color.FromArgb(34, 24, 45);
        public static readonly Color SecondaryBorder = Color.FromArgb(92, 69, 108);
        public static readonly Color Line = Color.FromArgb(58, 43, 74);
    }

    internal static class Ui
    {
        public static GraphicsPath RoundedPath(Rectangle bounds, int radius)
        {
            GraphicsPath path = new GraphicsPath();
            if (bounds.Width < 1 || bounds.Height < 1) return path;
            int d = Math.Min(Math.Min(bounds.Width, bounds.Height), Math.Max(1, radius) * 2);
            if (d < 2) d = 2;
            int x = bounds.X;
            int y = bounds.Y;
            int w = bounds.Width;
            int h = bounds.Height;
            path.AddArc(x, y, d, d, 180, 90);
            path.AddArc(x + w - d, y, d, d, 270, 90);
            path.AddArc(x + w - d, y + h - d, d, d, 0, 90);
            path.AddArc(x, y + h - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        public static Font MakeFont(float size, FontStyle style)
        {
            return new Font("Microsoft YaHei UI", size, style, GraphicsUnit.Point);
        }

        public static Image LoadResourceImage(string name)
        {
            try
            {
                using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
                {
                    if (stream == null) return null;
                    using (Image temp = Image.FromStream(stream))
                    {
                        return new Bitmap(temp);
                    }
                }
            }
            catch
            {
                return null;
            }
        }
    }

    internal sealed class RoundedButton : Button
    {
        private bool _hover;
        private bool _down;

        public Color FillColor { get; set; }
        public Color HoverColor { get; set; }
        public Color PressedColor { get; set; }
        public Color BorderColor { get; set; }
        public Color TextColor { get; set; }
        public Color DisabledFillColor { get; set; }
        public Color DisabledTextColor { get; set; }
        public int CornerRadius { get; set; }

        public RoundedButton()
        {
            FillColor = UiPalette.Accent;
            HoverColor = UiPalette.AccentHover;
            PressedColor = UiPalette.AccentPressed;
            BorderColor = Color.Transparent;
            TextColor = Color.FromArgb(36, 20, 47);
            DisabledFillColor = Color.FromArgb(58, 45, 68);
            DisabledTextColor = Color.FromArgb(133, 118, 143);
            CornerRadius = 12;
            FlatStyle = FlatStyle.Flat;
            FlatAppearance.BorderSize = 0;
            UseVisualStyleBackColor = false;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        }

        public RoundedButton(string text, Color backColor) : this()
        {
            Text = text;
            BackColor = backColor;
        }

        protected override void OnMouseEnter(EventArgs e)
        {
            _hover = true;
            Invalidate();
            base.OnMouseEnter(e);
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            _hover = false;
            _down = false;
            Invalidate();
            base.OnMouseLeave(e);
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            _down = true;
            Invalidate();
            base.OnMouseDown(e);
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            _down = false;
            Invalidate();
            base.OnMouseUp(e);
        }

        protected override void OnEnabledChanged(EventArgs e)
        {
            _hover = false;
            _down = false;
            Invalidate();
            base.OnEnabledChanged(e);
        }

        protected override void OnGotFocus(EventArgs e)
        {
            Invalidate();
            base.OnGotFocus(e);
        }

        protected override void OnLostFocus(EventArgs e)
        {
            Invalidate();
            base.OnLostFocus(e);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle bounds = new Rectangle(0, 0, Math.Max(1, Width - 1), Math.Max(1, Height - 1));
            using (GraphicsPath path = Ui.RoundedPath(bounds, CornerRadius))
            {
                Color fill;
                if (!Enabled) fill = DisabledFillColor;
                else if (_down) fill = PressedColor;
                else if (_hover) fill = HoverColor;
                else fill = FillColor;
                using (SolidBrush brush = new SolidBrush(fill))
                {
                    g.FillPath(brush, path);
                }
                if (Enabled && BorderColor.A > 0)
                {
                    using (Pen pen = new Pen(BorderColor, 1f))
                    {
                        g.DrawPath(pen, path);
                    }
                }
                if (Focused && ShowFocusCues)
                {
                    Color focusColor = Enabled ? TextColor : DisabledTextColor;
                    using (Pen focusPen = new Pen(Color.FromArgb(150, focusColor.R, focusColor.G, focusColor.B), 1f))
                    {
                        focusPen.DashStyle = DashStyle.Dot;
                        Rectangle focusRect = new Rectangle(3, 3, Math.Max(1, Width - 7), Math.Max(1, Height - 7));
                        using (GraphicsPath focusPath = Ui.RoundedPath(focusRect, Math.Max(2, CornerRadius - 3)))
                        {
                            g.DrawPath(focusPen, focusPath);
                        }
                    }
                }
            }
            Color textColor = Enabled ? TextColor : DisabledTextColor;
            TextRenderer.DrawText(g, Text, Font, new Rectangle(0, 0, Width, Height), textColor,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine |
                TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
        }
    }

    internal sealed class AccentProgressBar : Control
    {
        private int _value;
        private ProgressKind _kind;
        private readonly System.Windows.Forms.Timer _timer;
        private int _pos;
        private int _dir;

        public AccentProgressBar()
        {
            _kind = ProgressKind.Determinate;
            _dir = 1;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            TabStop = false;
            BackColor = UiPalette.Bg;
            _timer = new System.Windows.Forms.Timer();
            _timer.Interval = 20;
            _timer.Tick += delegate
            {
                if (_kind != ProgressKind.Marquee) return;
                int bar = MarqueeBarWidth();
                int max = Math.Max(0, Width - bar);
                _pos += _dir * 5;
                if (_pos >= max)
                {
                    _pos = max;
                    _dir = -1;
                }
                else if (_pos <= 0)
                {
                    _pos = 0;
                    _dir = 1;
                }
                Invalidate();
            };
        }

        public int Value
        {
            get { return _value; }
            set
            {
                _value = Math.Max(0, Math.Min(100, value));
                if (_kind == ProgressKind.Determinate) Invalidate();
            }
        }

        public ProgressKind Kind
        {
            get { return _kind; }
            set
            {
                if (_kind == value) return;
                _kind = value;
                if (_kind == ProgressKind.Marquee)
                {
                    _pos = 0;
                    _dir = 1;
                    _timer.Start();
                }
                else
                {
                    _timer.Stop();
                }
                Invalidate();
            }
        }

        private int MarqueeBarWidth()
        {
            return Math.Max(30, Math.Max(1, Width) / 4);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) _timer.Dispose();
            base.Dispose(disposing);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            int w = Math.Max(1, Width - 1);
            int h = Math.Max(1, Height - 1);
            using (GraphicsPath track = Ui.RoundedPath(new Rectangle(0, 0, w, h), Math.Max(1, h / 2)))
            using (SolidBrush trackBrush = new SolidBrush(Color.FromArgb(66, 49, 82)))
            {
                g.FillPath(trackBrush, track);
            }
            int barW;
            int x;
            if (_kind == ProgressKind.Marquee)
            {
                barW = MarqueeBarWidth();
                x = _pos;
            }
            else
            {
                barW = (int)Math.Round(w * (_value / 100.0));
                x = 0;
            }
            if (barW <= 0 || w <= 0) return;
            if (barW > w) barW = w;
            if (x < 0) x = 0;
            if (x + barW > w) barW = w - x;
            if (barW < 1) return;
            using (GraphicsPath bar = Ui.RoundedPath(new Rectangle(x, 0, barW, h), Math.Max(1, h / 2)))
            using (SolidBrush barBrush = new SolidBrush(UiPalette.Accent))
            {
                g.FillPath(barBrush, bar);
            }
        }
    }

    internal sealed class InstallerHeader : Control
    {
        private readonly Image _art;

        public InstallerHeader(Image art)
        {
            _art = art;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            TabStop = false;
            BackColor = UiPalette.HeaderLeft;
            Height = 116;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            using (LinearGradientBrush bg = new LinearGradientBrush(
                new Rectangle(0, 0, Math.Max(1, Width), Math.Max(1, Height)),
                UiPalette.HeaderLeft, UiPalette.HeaderRight, 0f))
            {
                g.FillRectangle(bg, 0, 0, Width, Height);
            }
            using (SolidBrush glow = new SolidBrush(Color.FromArgb(18, 255, 210, 235)))
            {
                g.FillEllipse(glow, Width - 200, -120, 320, 320);
            }
            using (SolidBrush glow2 = new SolidBrush(Color.FromArgb(15, 130, 140, 255)))
            {
                g.FillEllipse(glow2, 470, 36, 220, 220);
            }
            using (SolidBrush line = new SolidBrush(Color.FromArgb(100, UiPalette.Accent)))
            {
                g.FillRectangle(line, 0, Height - 1, Width, 1);
            }
            if (_art != null)
            {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.DrawImage(_art, new Rectangle(26, 22, 72, 72));
            }
            using (Font titleFont = Ui.MakeFont(16.5F, FontStyle.Bold))
            using (Font subtitleFont = Ui.MakeFont(9.5F, FontStyle.Regular))
            using (Font featuresFont = Ui.MakeFont(8.25F, FontStyle.Regular))
            {
                TextRenderer.DrawText(g, "千问大小姐 · Qwen Code 换肤安装器", titleFont, new Point(116, 22),
                    Color.FromArgb(255, 247, 252), TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                TextRenderer.DrawText(g, "双击安装 / 更新 / 卸载 · 自动定位 Qwen Code Desktop", subtitleFont,
                    new Point(118, 60), Color.FromArgb(232, 201, 226), TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                TextRenderer.DrawText(g, "内置 7 套主题 · 自由快捷键 · 背景呼吸 · 看板娘互动 · 非官方社区项目", featuresFont,
                    new Point(118, 84), Color.FromArgb(207, 179, 207), TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
            }
        }
    }

    internal sealed class InstallerException : Exception
    {
        public InstallerException(string message) : base(message) { }
    }

    internal static class WorkDirSecurity
    {
        internal const string WorkDirPrefix = "QwenCodeSkinSetup-";
        private const int SeFileObject = 1;
        private const uint LabelSecurityInformation = 0x00000010;
        private const uint SddlRevision1 = 1;
        private const byte MandatoryLabelAceType = 0x11;
        private const uint HighMandatoryLevelRid = 0x2000;
        private const byte ObjectInheritAce = 0x01;
        private const byte ContainerInheritAce = 0x02;
        private const int AclSizeInformationClass = 2;

        private static readonly SecurityIdentifier LocalSystemSid = new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null);
        private static readonly SecurityIdentifier AdministratorsSid = new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null);

        [StructLayout(LayoutKind.Sequential)]
        private struct AclSizeInformation
        {
            public uint AceCount;
            public uint AclBytesInUse;
            public uint AclBytesFree;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct AceHeader
        {
            public byte AceType;
            public byte AceFlags;
            public ushort AceSize;
        }

        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true, ExactSpelling = true)]
        private static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string stringSecurityDescriptor, uint revision, out IntPtr securityDescriptor, out uint securityDescriptorSize);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool GetSecurityDescriptorSacl(IntPtr securityDescriptor, out bool saclPresent, out IntPtr sacl, out bool saclDefaulted);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr LocalFree(IntPtr memory);

        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true, ExactSpelling = true)]
        private static extern uint SetNamedSecurityInfoW(string objectName, int objectType, uint securityInfo, IntPtr sidOwner, IntPtr sidGroup, IntPtr dacl, IntPtr sacl);

        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true, ExactSpelling = true)]
        private static extern uint GetNamedSecurityInfoW(string objectName, int objectType, uint securityInfo, out IntPtr sidOwner, out IntPtr sidGroup, out IntPtr dacl, out IntPtr sacl, out IntPtr securityDescriptor);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool GetAclInformation(IntPtr acl, out AclSizeInformation aclInformation, uint aclInformationLength, int aclInformationClass);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool GetAce(IntPtr acl, uint aceIndex, out IntPtr ace);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool IsValidSid(IntPtr sid);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern IntPtr GetSidSubAuthority(IntPtr sid, uint subAuthority);

        internal static bool IsProcessElevated()
        {
            using (WindowsIdentity identity = WindowsIdentity.GetCurrent())
            {
                if (identity == null) return false;
                WindowsPrincipal principal = new WindowsPrincipal(identity);
                return principal.IsInRole(WindowsBuiltInRole.Administrator);
            }
        }

        internal static string CreateSecureDirectory(bool elevated)
        {
            string workDir = Path.Combine(Path.GetTempPath(), WorkDirPrefix + Guid.NewGuid().ToString("N").Substring(0, 12));
            Directory.CreateDirectory(workDir);
            string stage = "设置访问控制列表";
            try
            {
                stage = "检查工作目录";
                if ((File.GetAttributes(workDir) & FileAttributes.ReparsePoint) != 0)
                {
                    throw new InstallerException("临时工作目录是重解析点，已中止。");
                }
                if (elevated)
                {
                    stage = "设置高完整性标签";
                    ApplyHighIntegrityLabel(workDir);
                    stage = "校验高完整性标签";
                    VerifyHighIntegrityLabel(workDir, true);
                }
                stage = "设置访问控制列表";
                ApplyRestrictedAcl(workDir);
                stage = "校验访问控制列表";
                VerifyRestrictedAcl(workDir, true, true);
                stage = "检查工作目录";
                if (Directory.GetFileSystemEntries(workDir).Length != 0)
                {
                    throw new InstallerException("临时工作目录在解压前出现了意外内容，已中止。");
                }
                return workDir;
            }
            catch (InstallerException ex)
            {
                CleanDirectory(workDir);
                if (elevated) throw new InstallerException("安装器正在以管理员身份运行，但临时工作目录的安全加固未通过：" + ex.Message);
                throw;
            }
            catch (Exception ex)
            {
                CleanDirectory(workDir);
                if (elevated)
                {
                    throw new InstallerException("安装器正在以管理员身份运行，但无法加固临时工作目录（" + stage + "失败：" + ex.Message + "）。为避免提权风险，已中止，未运行任何脚本。");
                }
                throw new InstallerException("无法加固临时工作目录（" + stage + "失败：" + ex.Message + "）。已中止，未运行任何脚本。");
            }
        }

        internal static void CleanDirectory(string directory)
        {
            try
            {
                if (!Directory.Exists(directory)) return;
                if ((File.GetAttributes(directory) & FileAttributes.ReparsePoint) != 0)
                {
                    Directory.Delete(directory, false);
                    return;
                }
                Directory.Delete(directory, true);
            }
            catch { }
        }

        internal static void ApplyRestrictedAcl(string directory)
        {
            SecurityIdentifier userSid;
            using (WindowsIdentity identity = WindowsIdentity.GetCurrent())
            {
                if (identity == null || identity.User == null) throw new InvalidOperationException("无法确定当前用户的 SID。");
                userSid = identity.User;
            }
            DirectorySecurity security = new DirectorySecurity();
            security.SetAccessRuleProtection(true, false);
            InheritanceFlags inheritance = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;
            security.AddAccessRule(new FileSystemAccessRule(userSid, FileSystemRights.FullControl, inheritance, PropagationFlags.None, AccessControlType.Allow));
            security.AddAccessRule(new FileSystemAccessRule(LocalSystemSid, FileSystemRights.FullControl, inheritance, PropagationFlags.None, AccessControlType.Allow));
            security.AddAccessRule(new FileSystemAccessRule(AdministratorsSid, FileSystemRights.FullControl, inheritance, PropagationFlags.None, AccessControlType.Allow));
            Directory.SetAccessControl(directory, security);
        }

        internal static void VerifyRestrictedAcl(string path, bool directory, bool requireProtected)
        {
            FileSystemSecurity security;
            try
            {
                security = directory
                    ? (FileSystemSecurity)Directory.GetAccessControl(path, AccessControlSections.Access)
                    : File.GetAccessControl(path, AccessControlSections.Access);
            }
            catch (Exception ex)
            {
                throw new InstallerException("无法读取临时工作目录的访问控制列表（" + ex.Message + "），已中止。");
            }
            if (directory && requireProtected)
            {
                DirectorySecurity directorySecurity = security as DirectorySecurity;
                if (directorySecurity == null || !directorySecurity.AreAccessRulesProtected)
                {
                    throw new InstallerException("临时工作目录没有关闭访问控制列表继承，已中止。");
                }
            }
            HashSet<string> allowed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            using (WindowsIdentity identity = WindowsIdentity.GetCurrent())
            {
                if (identity == null || identity.User == null) throw new InstallerException("无法确定当前用户的安全标识符（SID），已中止。");
                allowed.Add(identity.User.Value);
            }
            allowed.Add(LocalSystemSid.Value);
            allowed.Add(AdministratorsSid.Value);
            HashSet<string> present = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (AuthorizationRule rule in security.GetAccessRules(true, true, typeof(SecurityIdentifier)))
            {
                FileSystemAccessRule fileRule = rule as FileSystemAccessRule;
                if (fileRule == null || fileRule.AccessControlType != AccessControlType.Allow || fileRule.FileSystemRights != FileSystemRights.FullControl)
                {
                    throw new InstallerException("临时工作目录的访问控制列表包含非预期权限，已中止。");
                }
                SecurityIdentifier sid = fileRule.IdentityReference as SecurityIdentifier;
                if (sid == null || !allowed.Contains(sid.Value))
                {
                    throw new InstallerException("临时工作目录的访问控制列表包含非预期账户，已中止。");
                }
                present.Add(sid.Value);
            }
            if (present.Count != allowed.Count)
            {
                throw new InstallerException("临时工作目录的访问控制列表缺少必要的访问项，已中止。");
            }
        }

        internal static void ApplyHighIntegrityLabel(string directory)
        {
            IntPtr descriptor;
            uint descriptorSize;
            if (!ConvertStringSecurityDescriptorToSecurityDescriptorW("S:(ML;OICI;NW;;;HI)", SddlRevision1, out descriptor, out descriptorSize))
            {
                throw new Win32Exception(Marshal.GetLastWin32Error());
            }
            try
            {
                bool saclPresent;
                IntPtr sacl;
                bool saclDefaulted;
                if (!GetSecurityDescriptorSacl(descriptor, out saclPresent, out sacl, out saclDefaulted) || !saclPresent || sacl == IntPtr.Zero)
                {
                    throw new InvalidOperationException("无法生成高完整性标签的安全描述符。");
                }
                uint result = SetNamedSecurityInfoW(directory, SeFileObject, LabelSecurityInformation, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, sacl);
                if (result != 0) throw new Win32Exception((int)result);
            }
            finally
            {
                if (descriptor != IntPtr.Zero) LocalFree(descriptor);
            }
        }

        internal static void VerifyHighIntegrityLabel(string path, bool directoryRoot)
        {
            uint rid;
            byte aceFlags;
            bool found;
            try
            {
                found = TryGetMandatoryLabelRid(path, out rid, out aceFlags);
            }
            catch (Exception ex)
            {
                throw new InstallerException("无法读取临时工作目录的完整性标签（" + ex.Message + "），已中止。");
            }
            if (!found || rid < HighMandatoryLevelRid)
            {
                throw new InstallerException("临时工作目录的高完整性标签缺失或级别不足，已中止（管理员运行时必须用高完整性标签保护临时文件）。");
            }
            if (directoryRoot && (aceFlags & (ObjectInheritAce | ContainerInheritAce)) != (ObjectInheritAce | ContainerInheritAce))
            {
                throw new InstallerException("临时工作目录的高完整性标签未启用继承，已中止。");
            }
        }

        internal static bool TryGetMandatoryLabelRid(string path, out uint rid, out byte aceFlags)
        {
            rid = 0;
            aceFlags = 0;
            IntPtr sidOwner;
            IntPtr sidGroup;
            IntPtr dacl;
            IntPtr sacl;
            IntPtr descriptor;
            uint result = GetNamedSecurityInfoW(path, SeFileObject, LabelSecurityInformation, out sidOwner, out sidGroup, out dacl, out sacl, out descriptor);
            if (result != 0) throw new Win32Exception((int)result);
            try
            {
                if (descriptor == IntPtr.Zero) return false;
                bool saclPresent;
                IntPtr labelAcl;
                bool saclDefaulted;
                if (!GetSecurityDescriptorSacl(descriptor, out saclPresent, out labelAcl, out saclDefaulted))
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                }
                if (!saclPresent || labelAcl == IntPtr.Zero) return false;
                AclSizeInformation info;
                if (!GetAclInformation(labelAcl, out info, (uint)Marshal.SizeOf(typeof(AclSizeInformation)), AclSizeInformationClass))
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                }
                for (uint i = 0; i < info.AceCount; i++)
                {
                    IntPtr ace;
                    if (!GetAce(labelAcl, i, out ace)) throw new Win32Exception(Marshal.GetLastWin32Error());
                    AceHeader header = (AceHeader)Marshal.PtrToStructure(ace, typeof(AceHeader));
                    if (header.AceType != MandatoryLabelAceType) continue;
                    IntPtr labelSid = new IntPtr(ace.ToInt64() + 8);
                    if (!IsValidSid(labelSid)) continue;
                    IntPtr countPointer = GetSidSubAuthorityCount(labelSid);
                    if (countPointer == IntPtr.Zero) continue;
                    byte count = Marshal.ReadByte(countPointer);
                    if (count == 0) continue;
                    IntPtr ridPointer = GetSidSubAuthority(labelSid, (uint)(count - 1));
                    if (ridPointer == IntPtr.Zero) continue;
                    rid = (uint)Marshal.ReadInt32(ridPointer);
                    aceFlags = header.AceFlags;
                    return true;
                }
                return false;
            }
            finally
            {
                if (descriptor != IntPtr.Zero) LocalFree(descriptor);
            }
        }
    }

    internal sealed class PayloadManifest
    {
        public readonly Dictionary<string, byte[]> Files = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
        public readonly HashSet<string> Directories = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    }

    internal static class PayloadFiles
    {
        private const string PayloadResourceName = "payload.zip";
        private const int CopyBufferSize = 81920;

        internal static string NormalizePath(string path)
        {
            string full = Path.GetFullPath(path);
            string root = Path.GetPathRoot(full) ?? "";
            if (full.Length > root.Length)
            {
                full = full.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            }
            return full;
        }

        internal static PayloadManifest Extract(string destination)
        {
            string rootFull = NormalizePath(destination);
            string rootPrefix = rootFull + Path.DirectorySeparatorChar;
            PayloadManifest manifest = new PayloadManifest();
            manifest.Directories.Add(rootFull);
            using (Stream resource = Assembly.GetExecutingAssembly().GetManifestResourceStream(PayloadResourceName))
            {
                if (resource == null) throw new InstallerException("安装器内嵌资源缺失（payload.zip）。");
                using (MemoryStream memory = new MemoryStream())
                {
                    resource.CopyTo(memory);
                    memory.Position = 0;
                    using (ZipArchive archive = new ZipArchive(memory, ZipArchiveMode.Read))
                    {
                        foreach (ZipArchiveEntry entry in archive.Entries)
                        {
                            string relative = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                            if (relative.Length == 0)
                            {
                                manifest.Directories.Add(rootFull);
                                continue;
                            }
                            if (relative.IndexOf(':') >= 0 || Path.IsPathRooted(relative))
                            {
                                throw new InstallerException("内嵌资源路径异常。");
                            }
                            string target = Path.GetFullPath(Path.Combine(rootFull, relative));
                            if (!target.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase))
                            {
                                throw new InstallerException("内嵌资源路径异常。");
                            }
                            int unixType = (entry.ExternalAttributes >> 16) & 0xF000;
                            if (unixType == 0xA000) throw new InstallerException("内嵌资源包含不支持的符号链接条目。");
                            bool isDirectoryEntry = String.IsNullOrEmpty(entry.Name) ||
                                entry.FullName.EndsWith("/", StringComparison.Ordinal) ||
                                entry.FullName.EndsWith("\\", StringComparison.Ordinal);
                            if (isDirectoryEntry)
                            {
                                EnsureDirectory(manifest, rootFull, target);
                                continue;
                            }
                            string directory = Path.GetDirectoryName(target);
                            if (!String.IsNullOrEmpty(directory)) EnsureDirectory(manifest, rootFull, directory);
                            if (manifest.Files.ContainsKey(target)) throw new InstallerException("内嵌资源包含重复条目。");
                            using (Stream input = entry.Open())
                            using (FileStream output = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                            using (SHA256 sha = SHA256.Create())
                            {
                                byte[] buffer = new byte[CopyBufferSize];
                                int read;
                                while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                                {
                                    output.Write(buffer, 0, read);
                                    sha.TransformBlock(buffer, 0, read, null, 0);
                                }
                                sha.TransformFinalBlock(new byte[0], 0, 0);
                                output.Flush();
                                manifest.Files[target] = sha.Hash;
                            }
                        }
                    }
                }
            }
            if (manifest.Files.Count == 0) throw new InstallerException("内嵌资源为空。");
            return manifest;
        }

        private static void EnsureDirectory(PayloadManifest manifest, string rootFull, string directory)
        {
            string full = NormalizePath(directory);
            if (String.Equals(full, rootFull, StringComparison.OrdinalIgnoreCase)) return;
            string rootPrefix = rootFull + Path.DirectorySeparatorChar;
            if (!full.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase))
            {
                throw new InstallerException("内嵌资源路径异常。");
            }
            Directory.CreateDirectory(full);
            string current = full;
            while (current.Length > rootFull.Length && current.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase))
            {
                manifest.Directories.Add(current);
                current = Path.GetDirectoryName(current);
                if (String.IsNullOrEmpty(current)) break;
            }
        }

        internal static void Verify(string destination, PayloadManifest manifest, bool elevated)
        {
            if (manifest == null) throw new InstallerException("内嵌资源清单缺失，已中止。");
            string rootFull = NormalizePath(destination);
            if (!Directory.Exists(rootFull)) throw new InstallerException("临时工作目录已不存在，已中止。");
            if ((File.GetAttributes(rootFull) & FileAttributes.ReparsePoint) != 0) throw new InstallerException("临时工作目录是重解析点，已中止。");
            WorkDirSecurity.VerifyRestrictedAcl(rootFull, true, true);
            if (elevated) WorkDirSecurity.VerifyHighIntegrityLabel(rootFull, true);
            int fileCount = 0;
            VerifyDirectory(rootFull, rootFull, manifest, elevated, ref fileCount);
            if (fileCount != manifest.Files.Count)
            {
                throw new InstallerException("临时工作目录中的文件与内嵌资源清单不符（应为 " + manifest.Files.Count + " 个，实际 " + fileCount + " 个），已中止。");
            }
        }

        private static void VerifyDirectory(string current, string rootFull, PayloadManifest manifest, bool elevated, ref int fileCount)
        {
            string rootPrefix = rootFull + Path.DirectorySeparatorChar;
            string[] entries = Directory.GetFileSystemEntries(current);
            foreach (string entry in entries)
            {
                string full = NormalizePath(entry);
                if (!full.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase))
                {
                    throw new InstallerException("临时工作目录中出现越界路径，已中止。");
                }
                FileAttributes attributes = File.GetAttributes(full);
                if ((attributes & FileAttributes.ReparsePoint) != 0)
                {
                    throw new InstallerException("临时工作目录中出现重解析点，已中止。");
                }
                if ((attributes & FileAttributes.Directory) != 0)
                {
                    if (!manifest.Directories.Contains(full))
                    {
                        throw new InstallerException("临时工作目录中出现意外目录（" + Path.GetFileName(full) + "），已中止。");
                    }
                    WorkDirSecurity.VerifyRestrictedAcl(full, true, false);
                    if (elevated) WorkDirSecurity.VerifyHighIntegrityLabel(full, false);
                    VerifyDirectory(full, rootFull, manifest, elevated, ref fileCount);
                }
                else
                {
                    byte[] expected;
                    if (!manifest.Files.TryGetValue(full, out expected))
                    {
                        throw new InstallerException("临时工作目录中出现意外文件（" + Path.GetFileName(full) + "），已中止。");
                    }
                    WorkDirSecurity.VerifyRestrictedAcl(full, false, false);
                    if (elevated) WorkDirSecurity.VerifyHighIntegrityLabel(full, false);
                    byte[] actual = ComputeSha256(full);
                    if (!BytesEqual(expected, actual))
                    {
                        throw new InstallerException("内嵌资源完整性校验失败（" + Path.GetFileName(full) + " 在解压后被改动），已中止。");
                    }
                    fileCount++;
                }
            }
        }

        internal static byte[] ComputeSha256(string path)
        {
            using (FileStream stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (SHA256 sha = SHA256.Create())
            {
                return sha.ComputeHash(stream);
            }
        }

        private static bool BytesEqual(byte[] expected, byte[] actual)
        {
            if (expected == null || actual == null || expected.Length != actual.Length) return false;
            int difference = 0;
            for (int i = 0; i < expected.Length; i++) difference |= expected[i] ^ actual[i];
            return difference == 0;
        }
    }

    internal sealed class InstallerForm : Form
    {
        private const string SkinMarker = "QWEN_CODE_SKIN_START";
        private const string BannerResource = "banner.png";
        private const int ShellTimeoutMs = 180000;

        private readonly string _argRoot;
        private string _appRoot = "";
        private bool _busy;
        private bool _installMode;
        private bool _restartWanted;
        private bool _forceWanted;
        private bool _fetchingUpdate;
        private volatile bool _closeAfterCancel;
        private CancellationTokenSource _onlineCancel;

        private TextBox _pathBox;
        private RoundedButton _browseButton;
        private RoundedButton _detectButton;
        private RoundedButton _installButton;
        private RoundedButton _uninstallButton;
        private RoundedButton _onlineButton;
        private RoundedButton _closeButton;
        private CheckBox _restartCheck;
        private CheckBox _forceCheck;
        private Label _pathStatus;
        private Label _resultLabel;
        private Label _logHeader;
        private Label _hintLabel;
        private Label _disclaimerLabel;
        private LinkLabel _linkLabel;
        private AccentProgressBar _progress;
        private TextBox _logBox;

        public InstallerForm(string argRoot)
        {
            _argRoot = argRoot ?? "";
            Text = "千问大小姐 · Qwen Code 桌面换肤安装器";
            ClientSize = new Size(760, 594);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            MinimizeBox = true;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = UiPalette.Bg;
            ForeColor = UiPalette.Text;
            Font = Ui.MakeFont(9F, FontStyle.Regular);
            AutoScaleMode = AutoScaleMode.None;
            DoubleBuffered = true;
            try
            {
                Icon extracted = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (extracted != null) Icon = extracted;
            }
            catch { }
            BuildUi();
            DetectTarget();
            FormClosing += OnFormClosing;
        }

        private void BuildUi()
        {
            InstallerHeader header = new InstallerHeader(Ui.LoadResourceImage(BannerResource));
            header.Location = new Point(0, 0);
            header.Size = new Size(760, 116);
            Controls.Add(header);

            Label pathLabel = new Label();
            pathLabel.AutoSize = true;
            pathLabel.Text = "Qwen Code Desktop 安装位置";
            pathLabel.Location = new Point(24, 128);
            pathLabel.Font = Ui.MakeFont(9.5F, FontStyle.Bold);
            pathLabel.ForeColor = UiPalette.Text;
            pathLabel.BackColor = UiPalette.Bg;
            Controls.Add(pathLabel);

            _pathBox = new TextBox();
            _pathBox.AutoSize = false;
            _pathBox.Location = new Point(24, 152);
            _pathBox.Size = new Size(506, 30);
            _pathBox.ReadOnly = true;
            _pathBox.BorderStyle = BorderStyle.FixedSingle;
            _pathBox.BackColor = UiPalette.Panel;
            _pathBox.ForeColor = UiPalette.Text;
            _pathBox.Font = Ui.MakeFont(9.25F, FontStyle.Regular);
            _pathBox.TabStop = false;
            Controls.Add(_pathBox);

            _browseButton = new RoundedButton("浏览…", UiPalette.Bg);
            StyleSecondaryButton(_browseButton, 86, 32);
            _browseButton.Location = new Point(538, 151);
            _browseButton.Font = Ui.MakeFont(9F, FontStyle.Regular);
            _browseButton.Click += delegate { BrowseForRoot(); };
            Controls.Add(_browseButton);

            _detectButton = new RoundedButton("重新检测", UiPalette.Bg);
            StyleSecondaryButton(_detectButton, 104, 32);
            _detectButton.Location = new Point(632, 151);
            _detectButton.Font = Ui.MakeFont(9F, FontStyle.Regular);
            _detectButton.Click += delegate
            {
                DetectTarget();
                SetResult("已重新检测安装位置", UiPalette.Muted);
            };
            Controls.Add(_detectButton);

            _pathStatus = new Label();
            _pathStatus.Location = new Point(24, 187);
            _pathStatus.Size = new Size(712, 22);
            _pathStatus.AutoSize = false;
            _pathStatus.TextAlign = ContentAlignment.MiddleLeft;
            _pathStatus.Font = Ui.MakeFont(8.75F, FontStyle.Regular);
            _pathStatus.ForeColor = UiPalette.Muted;
            _pathStatus.BackColor = UiPalette.Bg;
            Controls.Add(_pathStatus);

            Panel separator = new Panel();
            separator.Location = new Point(24, 218);
            separator.Size = new Size(712, 1);
            separator.BackColor = UiPalette.Line;
            Controls.Add(separator);

            _restartCheck = new CheckBox();
            _restartCheck.AutoSize = true;
            _restartCheck.Location = new Point(24, 230);
            _restartCheck.Text = "安装完成后重新启动 Qwen Code Desktop（推荐）";
            _restartCheck.Checked = true;
            _restartCheck.Font = Ui.MakeFont(9F, FontStyle.Regular);
            _restartCheck.ForeColor = UiPalette.Text;
            _restartCheck.BackColor = UiPalette.Bg;
            _restartCheck.FlatStyle = FlatStyle.Flat;
            _restartCheck.CheckedChanged += delegate
            {
                if (!_restartCheck.Checked) _forceCheck.Checked = false;
            };
            Controls.Add(_restartCheck);

            _forceCheck = new CheckBox();
            _forceCheck.AutoSize = true;
            _forceCheck.Location = new Point(44, 258);
            _forceCheck.Text = "若 10 秒内未退出，自动强制结束旧进程（可能丢失未保存内容）";
            _forceCheck.Checked = false;
            _forceCheck.Font = Ui.MakeFont(8.75F, FontStyle.Regular);
            _forceCheck.ForeColor = UiPalette.Muted;
            _forceCheck.BackColor = UiPalette.Bg;
            _forceCheck.FlatStyle = FlatStyle.Flat;
            _forceCheck.CheckedChanged += delegate
            {
                if (_forceCheck.Checked && !_restartCheck.Checked) _restartCheck.Checked = true;
            };
            Controls.Add(_forceCheck);

            _installButton = new RoundedButton("安装 / 更新皮肤", UiPalette.Bg);
            _installButton.Location = new Point(24, 292);
            _installButton.Size = new Size(196, 44);
            _installButton.FillColor = UiPalette.Accent;
            _installButton.HoverColor = UiPalette.AccentHover;
            _installButton.PressedColor = UiPalette.AccentPressed;
            _installButton.BorderColor = Color.Transparent;
            _installButton.TextColor = Color.FromArgb(36, 20, 47);
            _installButton.DisabledFillColor = Color.FromArgb(62, 47, 73);
            _installButton.DisabledTextColor = Color.FromArgb(137, 121, 146);
            _installButton.Font = Ui.MakeFont(10.5F, FontStyle.Bold);
            _installButton.CornerRadius = 12;
            _installButton.Click += delegate { BeginOperation(true); };
            Controls.Add(_installButton);

            _uninstallButton = new RoundedButton("卸载（恢复原版）", UiPalette.Bg);
            _uninstallButton.Location = new Point(232, 292);
            _uninstallButton.Size = new Size(176, 44);
            _uninstallButton.FillColor = UiPalette.SecondaryFill;
            _uninstallButton.HoverColor = UiPalette.SecondaryHover;
            _uninstallButton.PressedColor = UiPalette.SecondaryPressed;
            _uninstallButton.BorderColor = UiPalette.SecondaryBorder;
            _uninstallButton.TextColor = Color.FromArgb(242, 226, 239);
            _uninstallButton.DisabledFillColor = Color.FromArgb(35, 27, 45);
            _uninstallButton.DisabledTextColor = Color.FromArgb(103, 91, 114);
            _uninstallButton.Font = Ui.MakeFont(9.5F, FontStyle.Regular);
            _uninstallButton.CornerRadius = 12;
            _uninstallButton.Click += delegate { BeginOperation(false); };
            Controls.Add(_uninstallButton);

            _onlineButton = new RoundedButton("在线获取最新版（联网）", UiPalette.Bg);
            StyleSecondaryButton(_onlineButton, 196, 44);
            _onlineButton.Location = new Point(424, 292);
            _onlineButton.Font = Ui.MakeFont(9F, FontStyle.Regular);
            _onlineButton.Click += delegate { BeginOnlineFetch(); };
            Controls.Add(_onlineButton);

            _closeButton = new RoundedButton("关闭", UiPalette.Bg);
            _closeButton.Location = new Point(644, 292);
            _closeButton.Size = new Size(92, 44);
            _closeButton.FillColor = UiPalette.SecondaryFill;
            _closeButton.HoverColor = UiPalette.SecondaryHover;
            _closeButton.PressedColor = UiPalette.SecondaryPressed;
            _closeButton.BorderColor = UiPalette.SecondaryBorder;
            _closeButton.TextColor = Color.FromArgb(242, 226, 239);
            _closeButton.DisabledFillColor = Color.FromArgb(35, 27, 45);
            _closeButton.DisabledTextColor = Color.FromArgb(103, 91, 114);
            _closeButton.Font = Ui.MakeFont(9.5F, FontStyle.Regular);
            _closeButton.CornerRadius = 12;
            _closeButton.Click += delegate { if (!_busy || _fetchingUpdate) Close(); };
            Controls.Add(_closeButton);

            _resultLabel = new Label();
            _resultLabel.Location = new Point(24, 348);
            _resultLabel.Size = new Size(712, 28);
            _resultLabel.AutoSize = false;
            _resultLabel.AutoEllipsis = true;
            _resultLabel.TextAlign = ContentAlignment.MiddleLeft;
            _resultLabel.Text = "准备就绪";
            _resultLabel.Font = Ui.MakeFont(10.5F, FontStyle.Bold);
            _resultLabel.ForeColor = UiPalette.Muted;
            _resultLabel.BackColor = UiPalette.Bg;
            Controls.Add(_resultLabel);

            _progress = new AccentProgressBar();
            _progress.Location = new Point(24, 385);
            _progress.Size = new Size(712, 10);
            Controls.Add(_progress);

            _logHeader = new Label();
            _logHeader.AutoSize = true;
            _logHeader.Text = "日志（安装过程中请勿关闭本窗口）";
            _logHeader.Location = new Point(24, 402);
            _logHeader.Font = Ui.MakeFont(8.5F, FontStyle.Bold);
            _logHeader.ForeColor = UiPalette.Muted;
            _logHeader.BackColor = UiPalette.Bg;
            Controls.Add(_logHeader);

            _logBox = new TextBox();
            _logBox.Multiline = true;
            _logBox.ReadOnly = true;
            _logBox.ScrollBars = ScrollBars.Vertical;
            _logBox.WordWrap = true;
            _logBox.Location = new Point(24, 423);
            _logBox.Size = new Size(712, 108);
            _logBox.BackColor = UiPalette.LogBg;
            _logBox.ForeColor = Color.FromArgb(220, 205, 222);
            _logBox.BorderStyle = BorderStyle.FixedSingle;
            _logBox.Font = new Font("Consolas", 8.25F, FontStyle.Regular, GraphicsUnit.Point);
            _logBox.TabStop = false;
            Controls.Add(_logBox);

            _hintLabel = new Label();
            _hintLabel.Location = new Point(24, 539);
            _hintLabel.Size = new Size(712, 20);
            _hintLabel.AutoSize = false;
            _hintLabel.TextAlign = ContentAlignment.MiddleLeft;
            _hintLabel.Text = "「安装 / 更新皮肤」使用内置版本离线安装；「在线获取最新版」需联网，校验后由你确认启动；下载中可直接关闭窗口取消。";
            _hintLabel.Font = Ui.MakeFont(8.5F, FontStyle.Regular);
            _hintLabel.ForeColor = UiPalette.Muted;
            _hintLabel.BackColor = UiPalette.Bg;
            Controls.Add(_hintLabel);

            _disclaimerLabel = new Label();
            _disclaimerLabel.AutoSize = true;
            _disclaimerLabel.Location = new Point(24, 562);
            _disclaimerLabel.Text = "非官方社区项目 · 素材版权归原权利人所有";
            _disclaimerLabel.Font = Ui.MakeFont(8.25F, FontStyle.Regular);
            _disclaimerLabel.ForeColor = Color.FromArgb(155, 139, 165);
            _disclaimerLabel.BackColor = UiPalette.Bg;
            Controls.Add(_disclaimerLabel);

            _linkLabel = new LinkLabel();
            _linkLabel.AutoSize = true;
            _linkLabel.Location = new Point(652, 562);
            _linkLabel.Text = "打开项目主页";
            _linkLabel.Font = Ui.MakeFont(8.25F, FontStyle.Regular);
            _linkLabel.LinkColor = UiPalette.Accent;
            _linkLabel.ActiveLinkColor = UiPalette.AccentHover;
            _linkLabel.VisitedLinkColor = UiPalette.Muted;
            _linkLabel.LinkBehavior = LinkBehavior.HoverUnderline;
            _linkLabel.BackColor = UiPalette.Bg;
            _linkLabel.LinkArea = new LinkArea(0, _linkLabel.Text.Length);
            _linkLabel.LinkClicked += OpenProjectPage;
            Controls.Add(_linkLabel);

            CancelButton = _closeButton;
        }

        private static void StyleSecondaryButton(RoundedButton button, int width, int height)
        {
            button.Size = new Size(width, height);
            button.FillColor = UiPalette.SecondaryFill;
            button.HoverColor = UiPalette.SecondaryHover;
            button.PressedColor = UiPalette.SecondaryPressed;
            button.BorderColor = UiPalette.SecondaryBorder;
            button.TextColor = Color.FromArgb(242, 226, 239);
            button.DisabledFillColor = Color.FromArgb(35, 27, 45);
            button.DisabledTextColor = Color.FromArgb(103, 91, 114);
            button.CornerRadius = 9;
        }

        private void DetectTarget()
        {
            string candidate = "";
            if (!String.IsNullOrEmpty(_argRoot)) candidate = NormalizeToWebShell(_argRoot);
            if (String.IsNullOrEmpty(candidate)) candidate = FindInstalledWebShell();
            _appRoot = candidate ?? "";
            _pathBox.Text = _appRoot;
            UpdateTargetState();
        }

        private void BrowseForRoot()
        {
            using (FolderBrowserDialog dialog = new FolderBrowserDialog())
            {
                dialog.Description = "选择 Qwen Code Desktop 安装目录，或其中的 runtime\\qwen-code\\lib\\web-shell 文件夹";
                dialog.ShowNewFolderButton = false;
                dialog.RootFolder = Environment.SpecialFolder.MyComputer;
                if (!String.IsNullOrEmpty(_appRoot)) dialog.SelectedPath = _appRoot;
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                string normalized = NormalizeToWebShell(dialog.SelectedPath);
                if (String.IsNullOrEmpty(normalized))
                {
                    MessageBox.Show(this,
                        "所选文件夹中找不到 Qwen Code Desktop 的 Web Shell（index.html）。\n\n请选择 Qwen Code Desktop 安装目录，或 ...\\runtime\\qwen-code\\lib\\web-shell 文件夹。",
                        "无法识别安装位置", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }
                _pathBox.Text = normalized;
                _appRoot = normalized;
                UpdateTargetState();
                SetResult("已选择安装位置", UiPalette.Muted);
            }
        }

        private void UpdateTargetState()
        {
            string path = _pathBox.Text == null ? "" : _pathBox.Text.Trim();
            bool valid = false;
            try
            {
                valid = path.Length > 0 && File.Exists(Path.Combine(path, "index.html"));
            }
            catch { valid = false; }
            _appRoot = valid ? path : "";
            bool installed = valid && IsSkinInstalled(path);
            if (valid)
            {
                _pathStatus.Text = "已找到 Qwen Code Desktop" + (installed ? " · 当前已安装皮肤，可更新" : " · 当前为原版外观");
                _pathStatus.ForeColor = UiPalette.Good;
            }
            else
            {
                _pathStatus.Text = "未找到 Qwen Code Desktop，请点「浏览…」选择安装目录";
                _pathStatus.ForeColor = UiPalette.Bad;
            }
            _installButton.Enabled = valid && !_busy;
            _uninstallButton.Enabled = valid && installed && !_busy;
            _onlineButton.Enabled = !_busy;
            _browseButton.Enabled = !_busy;
            _detectButton.Enabled = !_busy;
        }

        private static bool IsSkinInstalled(string root)
        {
            try
            {
                if (String.IsNullOrEmpty(root)) return false;
                string index = Path.Combine(root, "index.html");
                if (!File.Exists(index)) return false;
                string text = File.ReadAllText(index, Encoding.UTF8);
                return text.IndexOf(SkinMarker, StringComparison.Ordinal) >= 0;
            }
            catch
            {
                return false;
            }
        }

        private static bool HasWriteAccess(string root)
        {
            try
            {
                string probe = Path.Combine(root, ".qwen-skin-installer-probe-" + Guid.NewGuid().ToString("N"));
                using (FileStream fs = new FileStream(probe, FileMode.CreateNew, FileAccess.Write, FileShare.None, 1, FileOptions.DeleteOnClose))
                {
                    fs.WriteByte(0);
                }
                string index = Path.Combine(root, "index.html");
                using (FileStream fs2 = new FileStream(index, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite))
                {
                    fs2.Position = 0;
                }
                return true;
            }
            catch
            {
                return false;
            }
        }

        private void BeginOperation(bool install)
        {
            if (_busy) return;
            string root = _pathBox.Text == null ? "" : _pathBox.Text.Trim();
            if (root.Length == 0 || !File.Exists(Path.Combine(root, "index.html")))
            {
                MessageBox.Show(this, "没有找到有效的 Qwen Code Desktop 安装位置。请点「浏览…」选择正确的文件夹。",
                    "安装位置无效", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            if (!HasWriteAccess(root))
            {
                MessageBox.Show(this,
                    "当前用户对 Qwen Code 安装目录没有写入权限。\n\n请关闭本窗口，右键点击安装器并选择「以管理员身份运行」，或检查该目录的权限后重试。",
                    "需要写入权限", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            bool installed = IsSkinInstalled(root);
            if (!install && !installed)
            {
                MessageBox.Show(this, "当前安装位置没有检测到已安装的皮肤，无需卸载。",
                    "未安装皮肤", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (IsDesktopRunning() && !_restartCheck.Checked)
            {
                DialogResult answer = MessageBox.Show(this,
                    "Qwen Code Desktop 正在运行。\n\n你没有勾选「安装完成后重新启动 Qwen Code Desktop」，安装或卸载后需要手动完全退出并重新打开才能看到结果。\n\n仍要继续吗？",
                    "Qwen Code Desktop 正在运行", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2);
                if (answer != DialogResult.Yes) return;
            }

            _installMode = install;
            _fetchingUpdate = false;
            _closeAfterCancel = false;
            _restartWanted = _restartCheck.Checked;
            _forceWanted = _restartWanted && _forceCheck.Checked;
            _logBox.Clear();
            _installButton.Enabled = false;
            _uninstallButton.Enabled = false;
            SetBusy(true);
            _progress.Kind = install ? ProgressKind.Determinate : ProgressKind.Marquee;
            if (install) _progress.Value = 2;
            SetResult(install
                ? (installed ? "正在更新皮肤，请稍候…" : "正在安装皮肤，请稍候…")
                : "正在卸载皮肤并恢复原版外观…", UiPalette.Accent);
            Log(install ? (installed ? "开始更新皮肤。" : "开始安装皮肤。") : "开始卸载皮肤。");
            Log("目标：" + root);
            if (install)
            {
                Log("安装选项：" + (_restartWanted
                    ? ("完成后重启 Qwen Code Desktop" + (_forceWanted ? "，10 秒未退出则强制结束旧进程" : ""))
                    : "不自动重启"));
            }
            else
            {
                Log("卸载选项：" + (_restartWanted ? "完成后重启 Qwen Code Desktop" : "不自动重启"));
            }
            Thread worker = new Thread(delegate() { DoOperation(root, install); });
            worker.IsBackground = true;
            worker.Start();
        }

        private static string CurrentInstallerVersion()
        {
            try
            {
                return Assembly.GetExecutingAssembly().GetName().Version.ToString();
            }
            catch
            {
                return "未知";
            }
        }

        private static void CleanupOnlineWorkDir(string workDir)
        {
            if (String.IsNullOrEmpty(workDir)) return;
            for (int attempt = 0; attempt < 4; attempt++)
            {
                WorkDirSecurity.CleanDirectory(workDir);
                if (!Directory.Exists(workDir)) return;
                Thread.Sleep(200);
            }
        }

        private void BeginOnlineFetch()
        {
            if (_busy) return;
            DisposeOnlineCancel();
            _onlineCancel = new CancellationTokenSource();
            CancellationToken cancellationToken = _onlineCancel.Token;
            _fetchingUpdate = true;
            _closeAfterCancel = false;
            _logBox.Clear();
            _installButton.Enabled = false;
            _uninstallButton.Enabled = false;
            SetBusy(true);
            _closeButton.Enabled = true;
            _progress.Kind = ProgressKind.Determinate;
            _progress.Value = 0;
            SetResult("正在读取 GitHub 最新 Release 信息…", UiPalette.Accent);
            Log("开始在线获取最新版安装器（需要联网）；下载过程中可直接关闭窗口取消。");
            Action<string> status = delegate(string message)
            {
                if (_closeAfterCancel) return;
                SetResult(message, UiPalette.Accent);
                Log(message);
            };
            Action<int> progress = delegate(int percent)
            {
                if (_closeAfterCancel) return;
                SetProgressValue(percent);
            };
            Thread worker = new Thread(delegate()
            {
                string workDir = null;
                try
                {
                    bool elevated = WorkDirSecurity.IsProcessElevated();
                    workDir = WorkDirSecurity.CreateSecureDirectory(elevated);
                    LatestInstaller installer = ReleaseFetcher.FetchLatestInstaller(workDir, status, progress, cancellationToken);
                    BeginInvoke(new Action(delegate { FinishOnlineFetchSuccess(workDir, installer); }));
                }
                catch (Exception ex)
                {
                    CleanupOnlineWorkDir(workDir);
                    if (_closeAfterCancel || cancellationToken.IsCancellationRequested)
                    {
                        try
                        {
                            BeginInvoke(new Action(delegate { FinishOnlineFetchCanceled(); }));
                        }
                        catch
                        {
                        }
                        return;
                    }
                    string message = ex.Message;
                    try
                    {
                        BeginInvoke(new Action(delegate { FinishOnlineFetchFailure(message); }));
                    }
                    catch
                    {
                    }
                }
            });
            worker.IsBackground = true;
            worker.Start();
        }

        private void FinishOnlineFetchSuccess(string workDir, LatestInstaller installer)
        {
            if (_closeAfterCancel)
            {
                CleanupOnlineWorkDir(workDir);
                _fetchingUpdate = false;
                _closeAfterCancel = false;
                DisposeOnlineCancel();
                SetBusy(false);
                Close();
                return;
            }
            _fetchingUpdate = false;
            _closeAfterCancel = false;
            DisposeOnlineCancel();
            SetBusy(false);
            _progress.Kind = ProgressKind.Determinate;
            _progress.Value = 100;
            string version = String.IsNullOrEmpty(installer.Version) ? "未知" : installer.Version;
            Log("已下载并校验最新版安装器：" + installer.ReleaseTag + "，文件版本 " + version + "。");
            SetResult("最新版安装器已下载并通过 SHA-256 校验", UiPalette.Good);
            DialogResult answer = MessageBox.Show(this,
                "已从 GitHub 下载并校验最新版安装器。\n\n"
                + "GitHub Release：" + installer.ReleaseTag + "\n"
                + "安装器版本：" + version + "\n"
                + "当前离线安装器版本：" + CurrentInstallerVersion() + "\n\n"
                + "是否启动最新版安装器？",
                "在线获取成功", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
            if (answer == DialogResult.Yes)
            {
                try
                {
                    ProcessStartInfo startInfo = new ProcessStartInfo(installer.FilePath);
                    startInfo.UseShellExecute = true;
                    startInfo.WorkingDirectory = workDir;
                    Process.Start(startInfo);
                }
                catch (Exception ex)
                {
                    CleanupOnlineWorkDir(workDir);
                    _progress.Value = 0;
                    SetResult("在线获取失败 · 无法启动最新版安装器", UiPalette.Bad);
                    Log("无法启动最新版安装器：" + ex.Message);
                    MessageBox.Show(this,
                        "无法启动下载的最新版安装器。\n\n" + ex.Message + "\n\n请改用离线安装，或稍后重试。",
                        "启动失败", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }
                SetResult("已启动最新版安装器", UiPalette.Good);
                Log("已启动最新版安装器。");
                Close();
                return;
            }
            CleanupOnlineWorkDir(workDir);
            _progress.Value = 0;
            SetResult("已取消启动最新版安装器 · 可继续离线安装", UiPalette.Muted);
            Log("已取消启动下载的最新版安装器。");
        }

        private void FinishOnlineFetchFailure(string message)
        {
            if (_closeAfterCancel)
            {
                _fetchingUpdate = false;
                _closeAfterCancel = false;
                DisposeOnlineCancel();
                SetBusy(false);
                Close();
                return;
            }
            _fetchingUpdate = false;
            _closeAfterCancel = false;
            DisposeOnlineCancel();
            SetBusy(false);
            _progress.Kind = ProgressKind.Determinate;
            _progress.Value = 0;
            SetResult("在线获取失败 · 可继续使用离线安装", UiPalette.Bad);
            Log("在线获取失败：" + message);
            MessageBox.Show(this,
                "无法获取最新版安装器。\n\n" + message + "\n\n现在仍可使用「安装 / 更新皮肤」进行离线安装。",
                "在线获取失败", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }

        private void FinishOnlineFetchCanceled()
        {
            _fetchingUpdate = false;
            _closeAfterCancel = false;
            DisposeOnlineCancel();
            SetBusy(false);
            _progress.Kind = ProgressKind.Determinate;
            _progress.Value = 0;
            SetResult("已取消在线获取", UiPalette.Muted);
            Log("在线获取已取消。");
            Close();
        }

        private void DisposeOnlineCancel()
        {
            CancellationTokenSource source = _onlineCancel;
            _onlineCancel = null;
            if (source != null)
            {
                try { source.Dispose(); }
                catch { }
            }
        }

        private void SetBusy(bool busy)
        {
            _busy = busy;
            _pathBox.Enabled = !busy;
            _restartCheck.Enabled = !busy;
            _forceCheck.Enabled = !busy;
            _closeButton.Enabled = !busy;
            UpdateTargetState();
        }

        private void DoOperation(string root, bool install)
        {
            string workDir = null;
            bool success = false;
            string successMessage = "";
            try
            {
                bool elevated = WorkDirSecurity.IsProcessElevated();
                workDir = WorkDirSecurity.CreateSecureDirectory(elevated);
                PayloadManifest manifest = PayloadFiles.Extract(workDir);
                Log("内置资源已就绪。");
                if (install) SetProgressValue(8);
                string encodedCommand = EncodeLauncherScript(BuildLauncherScript(workDir, root, install, install && _restartWanted, install && _forceWanted));
                Log(install ? "正在运行安装脚本，请稍候…" : "正在运行卸载脚本，请稍候…");
                PayloadFiles.Verify(workDir, manifest, elevated);
                int exitCode = RunPowerShell(encodedCommand, workDir, install);
                if (exitCode != 0)
                {
                    throw new InstallerException(install
                        ? "安装脚本返回错误（退出代码 " + exitCode + "）。"
                        : "卸载脚本返回错误（退出代码 " + exitCode + "）。");
                }
                if (install)
                {
                    if (!IsSkinInstalled(root))
                    {
                        throw new InstallerException("安装脚本已结束，但没有在目标目录找到皮肤入口。");
                    }
                    string skinJs = Path.Combine(root, @"assets\qwen-skin\qwen-skin.js");
                    if (!File.Exists(skinJs))
                    {
                        throw new InstallerException("安装脚本已结束，但没有找到已复制的皮肤文件。");
                    }
                    if (_restartWanted)
                    {
                        successMessage = IsDesktopRunning()
                            ? "安装完成 · 按默认 Ctrl + Shift + K 打开换肤面板"
                            : "安装完成 · 请手动打开 Qwen Code Desktop，再按 Ctrl + Shift + K";
                    }
                    else
                    {
                        successMessage = "安装完成 · 请完全退出并重新打开 Qwen Code Desktop";
                    }
                    Log("安装完成。");
                }
                else
                {
                    if (IsSkinInstalled(root))
                    {
                        throw new InstallerException("卸载脚本已结束，但皮肤入口仍然存在。");
                    }
                    bool restarted = false;
                    if (_restartWanted) restarted = RestartDesktop(root);
                    successMessage = restarted
                        ? "卸载完成 · 已恢复原版外观并重启 Qwen Code Desktop"
                        : "卸载完成 · 已恢复原版外观，请重新打开 Qwen Code Desktop";
                    Log("卸载完成。");
                }
                success = true;
                SetProgressValue(100);
            }
            catch (Exception ex)
            {
                Log("错误：" + ex.Message);
            }
            finally
            {
                if (workDir != null)
                {
                    WorkDirSecurity.CleanDirectory(workDir);
                }
                try
                {
                    BeginInvoke(new Action(delegate { FinishOperation(success, successMessage, install); }));
                }
                catch { }
            }
        }

        internal static string BuildLauncherScript(string workDir, string root, bool install, bool restart, bool force)
        {
            StringBuilder script = new StringBuilder();
            script.AppendLine("[Console]::OutputEncoding = [System.Text.Encoding]::UTF8");
            script.AppendLine("$ErrorActionPreference = 'Stop'");
            script.AppendLine("try {");
            script.Append("    & '");
            script.Append(EscapePs(Path.Combine(workDir, install ? "install.ps1" : "uninstall.ps1")));
            script.Append("' -AppRoot '");
            script.Append(EscapePs(root));
            script.Append("'");
            if (install && restart) script.Append(" -Restart");
            if (install && force) script.Append(" -Force");
            script.AppendLine();
            script.AppendLine("    exit 0");
            script.AppendLine("} catch {");
            script.AppendLine("    [Console]::Error.WriteLine($_.Exception.Message)");
            script.AppendLine("    exit 1");
            script.AppendLine("}");
            return script.ToString();
        }

        internal static string EncodeLauncherScript(string script)
        {
            return Convert.ToBase64String(Encoding.Unicode.GetBytes(script ?? ""));
        }

        internal static string EscapePs(string value)
        {
            return (value ?? "").Replace("'", "''");
        }

        private int RunPowerShell(string encodedCommand, string workDir, bool install)
        {
            string powershell = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System),
                @"WindowsPowerShell\v1.0\powershell.exe");
            ProcessStartInfo info = new ProcessStartInfo();
            info.FileName = powershell;
            info.Arguments = "-NoProfile -ExecutionPolicy Bypass -EncodedCommand " + encodedCommand;
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.WindowStyle = ProcessWindowStyle.Hidden;
            info.RedirectStandardOutput = true;
            info.RedirectStandardError = true;
            info.StandardOutputEncoding = Encoding.UTF8;
            info.StandardErrorEncoding = Encoding.UTF8;
            info.WorkingDirectory = workDir;
            using (Process process = new Process())
            {
                process.StartInfo = info;
                process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e)
                {
                    if (e.Data != null) OnPowerShellLine(e.Data, false, install);
                };
                process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
                {
                    if (e.Data != null) OnPowerShellLine(e.Data, true, install);
                };
                try
                {
                    process.Start();
                }
                catch (Exception ex)
                {
                    throw new InstallerException("无法启动 PowerShell：" + ex.Message);
                }
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
                if (!process.WaitForExit(ShellTimeoutMs))
                {
                    try { process.Kill(); } catch { }
                    throw new InstallerException((install ? "安装" : "卸载") + "脚本运行超过 " + (ShellTimeoutMs / 1000) + " 秒，已中止。");
                }
                process.WaitForExit();
                return process.ExitCode;
            }
        }

        private void OnPowerShellLine(string line, bool isError, bool install)
        {
            if (String.IsNullOrWhiteSpace(line)) return;
            Log(line);
            if (!install) return;
            Match match = Regex.Match(line, @"^\s*\[(\d)/5\]");
            if (match.Success)
            {
                int step;
                if (Int32.TryParse(match.Groups[1].Value, out step))
                {
                    SetProgressValue(Math.Min(95, step * 20));
                }
            }
        }

        private void FinishOperation(bool success, string message, bool install)
        {
            SetBusy(false);
            _progress.Kind = ProgressKind.Determinate;
            _progress.Value = success ? 100 : 0;
            if (success)
            {
                SetResult(message, UiPalette.Good);
            }
            else
            {
                SetResult(install ? "安装失败 · 请查看下方日志" : "卸载失败 · 请查看下方日志", UiPalette.Bad);
            }
            UpdateTargetState();
        }

        private bool RestartDesktop(string root)
        {
            Process[] processes = Process.GetProcessesByName("qwen-code-desktop");
            if (processes.Length > 0)
            {
                Log("正在请求 Qwen Code Desktop 正常退出…");
                foreach (Process process in processes)
                {
                    try { process.CloseMainWindow(); } catch { }
                }
                foreach (Process process in processes)
                {
                    try { process.Dispose(); } catch { }
                }
                DateTime deadline = DateTime.UtcNow.AddSeconds(10);
                while (DateTime.UtcNow < deadline)
                {
                    if (!IsDesktopRunning()) break;
                    Thread.Sleep(250);
                }
                if (IsDesktopRunning())
                {
                    if (_forceWanted)
                    {
                        Log("Qwen Code Desktop 未在 10 秒内退出，强制结束旧进程。");
                        foreach (Process process in Process.GetProcessesByName("qwen-code-desktop"))
                        {
                            try { process.Kill(); } catch { } finally { try { process.Dispose(); } catch { } }
                        }
                        Thread.Sleep(500);
                    }
                    else
                    {
                        Log("提示：Qwen Code Desktop 未在 10 秒内退出，未强制关闭。请手动完全退出后重新打开。");
                        return false;
                    }
                }
            }
            string exe = FindDesktopExe(root);
            if (String.IsNullOrEmpty(exe))
            {
                Log("没有找到 qwen-code-desktop.exe，请手动重新打开 Qwen Code Desktop。");
                return false;
            }
            if (!IsDesktopRunning())
            {
                try
                {
                    Process.Start(new ProcessStartInfo(exe)
                    {
                        UseShellExecute = true,
                        WorkingDirectory = Path.GetDirectoryName(exe)
                    });
                    Log("已重新启动 Qwen Code Desktop。");
                    return true;
                }
                catch (Exception ex)
                {
                    Log("重新启动失败：" + ex.Message);
                    return false;
                }
            }
            return false;
        }

        private static string FindDesktopExe(string root)
        {
            try
            {
                DirectoryInfo directory = new DirectoryInfo(root);
                for (int i = 0; i < 7 && directory != null; i++)
                {
                    string candidate = Path.Combine(directory.FullName, "qwen-code-desktop.exe");
                    if (File.Exists(candidate)) return candidate;
                    directory = directory.Parent;
                }
            }
            catch { }
            return "";
        }

        private static bool IsDesktopRunning()
        {
            Process[] processes = Process.GetProcessesByName("qwen-code-desktop");
            bool running = processes.Length > 0;
            foreach (Process process in processes)
            {
                try { process.Dispose(); } catch { }
            }
            return running;
        }

        private void SetResult(string text, Color color)
        {
            if (IsDisposed) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(delegate { SetResult(text, color); })); } catch { }
                return;
            }
            if (_resultLabel == null || _resultLabel.IsDisposed) return;
            _resultLabel.Text = text;
            _resultLabel.ForeColor = color;
        }

        private void SetProgressValue(int value)
        {
            if (IsDisposed) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(delegate { SetProgressValue(value); })); } catch { }
                return;
            }
            if (_progress == null || _progress.IsDisposed) return;
            _progress.Kind = ProgressKind.Determinate;
            _progress.Value = value;
        }

        private void Log(string message)
        {
            if (String.IsNullOrEmpty(message)) return;
            if (IsDisposed) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(delegate { AppendLog(message); })); } catch { }
                return;
            }
            AppendLog(message);
        }

        private void AppendLog(string message)
        {
            if (_logBox == null || _logBox.IsDisposed) return;
            string cleaned = message.Replace("\r\n", "\n").Replace('\r', '\n');
            if (cleaned.EndsWith("\n", StringComparison.Ordinal)) cleaned = cleaned.Substring(0, cleaned.Length - 1);
            _logBox.AppendText(cleaned.Replace("\n", Environment.NewLine) + Environment.NewLine);
            _logBox.SelectionStart = _logBox.TextLength;
            _logBox.ScrollToCaret();
        }

        private void OpenProjectPage(object sender, LinkLabelLinkClickedEventArgs e)
        {
            try
            {
                Process.Start(new ProcessStartInfo("https://github.com/pdicctv/qwen-code-skin") { UseShellExecute = true });
            }
            catch (Exception ex)
            {
                Log("无法打开项目主页：" + ex.Message);
            }
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            if (!_busy) return;
            if (_fetchingUpdate)
            {
                e.Cancel = true;
                if (!_closeAfterCancel)
                {
                    _closeAfterCancel = true;
                    _closeButton.Enabled = false;
                    if (_onlineCancel != null)
                    {
                        try { _onlineCancel.Cancel(); }
                        catch { }
                    }
                    ReleaseFetcher.AbortCurrentRequest();
                    SetResult("正在取消在线获取，请稍候…", UiPalette.Accent);
                    Log("正在取消在线获取并清理临时文件…");
                }
                return;
            }
            e.Cancel = true;
            SetResult(_installMode ? "正在安装，请稍候完成后再关闭…" : "正在卸载，请稍候完成后再关闭…", UiPalette.Accent);
        }

        private static IEnumerable<string> EnumerateCandidateRoots()
        {
            List<string> roots = new List<string>();
            AddRegistryRoots(RegistryHive.LocalMachine, RegistryView.Registry64, roots);
            AddRegistryRoots(RegistryHive.LocalMachine, RegistryView.Registry32, roots);
            AddRegistryRoots(RegistryHive.CurrentUser, RegistryView.Registry64, roots);
            AddRegistryRoots(RegistryHive.CurrentUser, RegistryView.Registry32, roots);

            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (!String.IsNullOrEmpty(local))
            {
                roots.Add(Path.Combine(local, @"Programs\Qwen Code Desktop"));
                roots.Add(Path.Combine(local, "Qwen Code Desktop"));
            }
            string programs = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            if (!String.IsNullOrEmpty(programs))
            {
                roots.Add(Path.Combine(programs, "Qwen Code Desktop"));
                roots.Add(Path.Combine(programs, @"Programs\Qwen Code Desktop"));
            }
            string programsX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            if (!String.IsNullOrEmpty(programsX86))
            {
                roots.Add(Path.Combine(programsX86, "Qwen Code Desktop"));
            }
            try
            {
                foreach (Process process in Process.GetProcessesByName("qwen-code-desktop"))
                {
                    try
                    {
                        roots.Add(process.MainModule.FileName);
                    }
                    catch { }
                    finally { try { process.Dispose(); } catch { } }
                }
            }
            catch { }

            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (string root in roots)
            {
                string trimmed = root == null ? "" : root.Trim().Trim('"');
                if (trimmed.Length == 0) continue;
                if (seen.Add(trimmed)) yield return trimmed;
            }
        }

        private static void AddRegistryRoots(RegistryHive hive, RegistryView view, List<string> roots)
        {
            try
            {
                using (RegistryKey baseKey = RegistryKey.OpenBaseKey(hive, view))
                using (RegistryKey uninstall = baseKey.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"))
                {
                    if (uninstall == null) return;
                    foreach (string name in uninstall.GetSubKeyNames())
                    {
                        try
                        {
                            using (RegistryKey sub = uninstall.OpenSubKey(name))
                            {
                                if (sub == null) continue;
                                object displayName = sub.GetValue("DisplayName");
                                if (displayName == null || !String.Equals(Convert.ToString(displayName), "Qwen Code Desktop", StringComparison.OrdinalIgnoreCase)) continue;
                                object location = sub.GetValue("InstallLocation");
                                if (location == null) continue;
                                string root = Convert.ToString(location).Trim().Trim('"');
                                if (root.Length > 0) roots.Add(root);
                            }
                        }
                        catch { }
                    }
                }
            }
            catch { }
        }

        private static string FindInstalledWebShell()
        {
            try
            {
                foreach (string root in EnumerateCandidateRoots())
                {
                    string webShell = NormalizeToWebShell(root);
                    if (!String.IsNullOrEmpty(webShell)) return webShell;
                }
            }
            catch { }
            return "";
        }

        private static string NormalizeToWebShell(string input)
        {
            try
            {
                if (String.IsNullOrEmpty(input)) return null;
                string path = input.Trim().Trim('"');
                if (path.EndsWith("index.html", StringComparison.OrdinalIgnoreCase))
                {
                    return File.Exists(path) ? Path.GetDirectoryName(path) : null;
                }
                if (path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                {
                    if (!File.Exists(path)) return null;
                    path = Path.GetDirectoryName(path);
                }
                if (!Directory.Exists(path)) return null;
                if (File.Exists(Path.Combine(path, "index.html"))) return path;
                string[] relatives = new string[]
                {
                    @"runtime\qwen-code\lib\web-shell",
                    @"qwen-code\lib\web-shell",
                    @"lib\web-shell",
                    "web-shell"
                };
                foreach (string relative in relatives)
                {
                    string candidate = Path.Combine(path, relative);
                    if (File.Exists(Path.Combine(candidate, "index.html"))) return candidate;
                }
                return null;
            }
            catch
            {
                return null;
            }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            string overrideRoot = "";
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--app-root" && i + 1 < args.Length)
                {
                    overrideRoot = args[i + 1];
                    break;
                }
                if (args[i].StartsWith("--app-root=", StringComparison.OrdinalIgnoreCase))
                {
                    overrideRoot = args[i].Substring("--app-root=".Length);
                    break;
                }
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new InstallerForm(overrideRoot));
        }
    }
}
