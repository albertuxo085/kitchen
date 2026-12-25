// Per-user installer and uninstaller for the packaged Windows app.
//
// Compiled twice by build.mjs with the C# compiler that ships with Windows
// (C# 5 syntax only): once with the UNINSTALLER symbol, and once with the app
// embedded as a zip resource.
//
// Never touches the app's data (%APPDATA%\kitchen): library, saved logins and
// installed games survive upgrades and uninstalls.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Kitchen")]
[assembly: AssemblyProduct("Kitchen")]
[assembly: AssemblyDescription("Kitchen, an unofficial app for itch.io")]

static class App
{
    public const string Name = "Kitchen";
    public const string Title = "Kitchen (unofficial itch.io app)";
    public const string Exe = "kitchen.exe";
    public const string Uninstaller = "uninstall.exe";
    // Lists every file we installed, so that upgrading and uninstalling only
    // ever delete our own files.
    public const string Manifest = "installed-files.txt";
    // The app starts in the language chosen here, unless its preferences say
    // otherwise. Read by src/main/util/installer-language.ts
    public const string LanguageFile = "language.txt";
    public const string AppUserModelId = "io.github.albertuxo085.kitchen";
    public const string UninstallKey =
        @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Kitchen";
    public const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

    public static string DefaultDir
    {
        get
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs", Name);
        }
    }

    public static string StartMenuShortcut
    {
        get
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name + ".lnk");
        }
    }

    public static string DesktopShortcut
    {
        get
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                Name + ".lnk");
        }
    }

    public static bool IsInside(string path, string dir)
    {
        string root = Path.GetFullPath(dir).TrimEnd('\\') + "\\";
        return Path.GetFullPath(path).StartsWith(root, StringComparison.OrdinalIgnoreCase);
    }

    public static bool IsRunning(string dir)
    {
        foreach (Process p in Process.GetProcessesByName(Name))
        {
            using (p)
            {
                try
                {
                    if (IsInside(p.MainModule.FileName, dir)) return true;
                }
                catch (Exception)
                {
                    // exited meanwhile, or belongs to another user
                }
            }
        }
        return false;
    }

    static string[] ReadManifest(string dir)
    {
        string manifest = Path.Combine(dir, Manifest);
        return File.Exists(manifest) ? File.ReadAllLines(manifest, Encoding.UTF8) : null;
    }

    // Deletes the files listed in the manifest, except those in `keep`, and
    // then the folders that ended up empty. Anything else is left alone.
    public static void RemoveInstalledFiles(string dir, ICollection<string> keep)
    {
        string[] files = ReadManifest(dir);
        if (files == null) return;

        var folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (string relative in files)
        {
            if (relative.Length == 0) continue;
            string path = Path.GetFullPath(Path.Combine(dir, relative));
            if (!IsInside(path, dir)) continue;
            for (string d = Path.GetDirectoryName(path); IsInside(d, dir); d = Path.GetDirectoryName(d))
            {
                folders.Add(d);
            }
            if (keep == null || !keep.Contains(relative)) DeleteFile(path);
        }
        if (keep == null) DeleteFile(Path.Combine(dir, Manifest));

        var deepestFirst = new List<string>(folders);
        deepestFirst.Sort((a, b) => b.Length.CompareTo(a.Length));
        if (keep == null) deepestFirst.Add(dir);
        foreach (string folder in deepestFirst)
        {
            if (Directory.Exists(folder) &&
                Directory.GetFileSystemEntries(folder).Length == 0)
            {
                Directory.Delete(folder);
            }
        }
    }

    // Antivirus scans can briefly lock files, hence the retries.
    static void DeleteFile(string path)
    {
        for (int attempt = 0; File.Exists(path); attempt++)
        {
            try
            {
                File.Delete(path);
                return;
            }
            catch (Exception e)
            {
                if (attempt >= 20 ||
                    !(e is IOException || e is UnauthorizedAccessException)) throw;
                Thread.Sleep(250);
            }
        }
    }
}

// Everything the user reads comes from strings.ini
static class Texts
{
    static readonly Dictionary<string, Dictionary<string, string>> all = Load();
    public static string Language = Detect();

    public static bool RightToLeft
    {
        get { return Language == "ar" || Language == "fa" || Language == "he"; }
    }

    public static string Get(string key)
    {
        string text;
        return all[Language].TryGetValue(key, out text) ? text : all["en"][key];
    }

    public static IEnumerable<string> Languages
    {
        get { return all.Keys; }
    }

    public static string NameOf(string language)
    {
        return all[language]["name"];
    }

    public static bool Use(string language)
    {
        if (language == null || !all.ContainsKey(language)) return false;
        Language = language;
        return true;
    }

    // The language chosen when the app in this folder was installed
    public static void UseInstalled(string dir)
    {
        string file = Path.Combine(dir, App.LanguageFile);
        if (File.Exists(file)) Use(File.ReadAllText(file).Trim());
    }

    static string Detect()
    {
        CultureInfo culture = CultureInfo.CurrentUICulture;
        string two = culture.TwoLetterISOLanguageName;
        if (two == "pt") return culture.Name == "pt-BR" ? "pt_BR" : "pt_PT";
        if (two == "id") return "in";
        if (two == "no" || two == "nn") return "nb";
        return all.ContainsKey(two) ? two : "en";
    }

    static Dictionary<string, Dictionary<string, string>> Load()
    {
        var result = new Dictionary<string, Dictionary<string, string>>();
        Dictionary<string, string> section = null;
        using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("strings.ini"))
        using (var reader = new StreamReader(stream, Encoding.UTF8))
        {
            string line;
            while ((line = reader.ReadLine()) != null)
            {
                int equals = line.IndexOf('=');
                if (line.StartsWith("["))
                {
                    section = new Dictionary<string, string>();
                    result.Add(line.Trim('[', ']', ' '), section);
                }
                else if (equals > 0 && !line.StartsWith(";"))
                {
                    section.Add(line.Substring(0, equals), line.Substring(equals + 1));
                }
            }
        }
        return result;
    }
}

static class Message
{
    public static DialogResult Show(string text, MessageBoxButtons buttons, MessageBoxIcon icon)
    {
        return MessageBox.Show(
            text, App.Title, buttons, icon, MessageBoxDefaultButton.Button1,
            Texts.RightToLeft ? MessageBoxOptions.RtlReading | MessageBoxOptions.RightAlign : 0);
    }
}

class Options
{
    public string Dir = App.DefaultDir;
    public bool Silent;
    // Only files: no shortcuts and no registry. Meant for testing.
    public bool FilesOnly;
    public bool FromTemp;

    public static Options Parse(string[] args)
    {
        var o = new Options();
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--silent") o.Silent = true;
            else if (args[i] == "--files-only") o.FilesOnly = true;
            else if (args[i] == "--from-temp") o.FromTemp = true;
            else if (args[i] == "--dir" && i + 1 < args.Length) o.Dir = Path.GetFullPath(args[++i]);
            else if (args[i] == "--lang" && i + 1 < args.Length && Texts.Use(args[i + 1])) i++;
            else throw new ArgumentException("Unknown option: " + args[i]);
        }
        return o;
    }
}

#if UNINSTALLER

static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        bool silent = false;
        try
        {
            Options o = Options.Parse(args);
            silent = o.Silent;
            string self = Assembly.GetExecutingAssembly().Location;

            if (!o.FromTemp)
            {
                string dir = Path.GetDirectoryName(self);
                Texts.UseInstalled(dir);
                if (!File.Exists(Path.Combine(dir, App.Manifest)))
                {
                    throw new Exception("Missing " + Path.Combine(dir, App.Manifest));
                }
                if (App.IsRunning(dir))
                {
                    throw new Exception(Texts.Get("running"));
                }
                if (!silent && Message.Show(
                    Texts.Get("uninstall") + "\n\n" + Texts.Get("keeps"),
                    MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
                {
                    return 1;
                }
                // A running program can't delete itself: continue from a copy.
                string copy = Path.Combine(
                    Path.GetTempPath(), "kitchen-uninstall-" + Guid.NewGuid().ToString("N") + ".exe");
                File.Copy(self, copy);
                Process.Start(new ProcessStartInfo
                {
                    FileName = copy,
                    Arguments = "--from-temp --lang " + Texts.Language + " --dir \"" + dir + "\"" +
                        (o.Silent ? " --silent" : "") + (o.FilesOnly ? " --files-only" : ""),
                    UseShellExecute = false,
                    WorkingDirectory = Path.GetTempPath(),
                });
                return 0;
            }

            App.RemoveInstalledFiles(o.Dir, null);
            if (!o.FilesOnly)
            {
                Shell.DeleteShortcutTo(App.StartMenuShortcut, o.Dir);
                Shell.DeleteShortcutTo(App.DesktopShortcut, o.Dir);
                Registry.CurrentUser.DeleteSubKeyTree(App.UninstallKey, false);
                RemoveLoginItem(o.Dir);
            }
            if (!silent)
            {
                Message.Show(
                    Texts.Get("uninstalled") + (Directory.Exists(o.Dir)
                        ? "\n\n" + Texts.Get("leftovers") + "\n" + o.Dir : ""),
                    MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            return 0;
        }
        catch (Exception e)
        {
            if (silent) Console.Error.WriteLine(e);
            else Message.Show(e.Message, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 2;
        }
    }

    // Left behind by the "run at startup" preference
    static void RemoveLoginItem(string dir)
    {
        using (RegistryKey run = Registry.CurrentUser.OpenSubKey(App.RunKey, true))
        {
            if (run == null) return;
            foreach (string name in run.GetValueNames())
            {
                string value = run.GetValue(name) as string;
                if (value != null && value.TrimStart('"').StartsWith(
                    Path.Combine(dir, App.Exe), StringComparison.OrdinalIgnoreCase))
                {
                    run.DeleteValue(name);
                }
            }
        }
    }
}

#else

static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool silent = false;
        try
        {
            Options o = Options.Parse(args);
            silent = o.Silent;
            if (silent)
            {
                Install(o, false, null);
                return 0;
            }
            using (var form = new InstallForm(o))
            {
                Application.Run(form);
                return form.Installed ? 0 : 1;
            }
        }
        catch (Exception e)
        {
            if (silent) Console.Error.WriteLine(e);
            else Message.Show(e.Message, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 2;
        }
    }

    public static void Install(Options o, bool desktopShortcut, Action<int> progress)
    {
        string dir = o.Dir;
        if (App.IsRunning(dir))
        {
            throw new Exception(Texts.Get("running"));
        }
        if (Directory.Exists(dir) && Directory.GetFileSystemEntries(dir).Length > 0 &&
            !File.Exists(Path.Combine(dir, App.Manifest)))
        {
            throw new Exception(Texts.Get("foreign") + "\n" + dir);
        }

        // Unpack next to the final folder first, so that running out of disk
        // space or a damaged installer can't break an existing install.
        string staging = dir.TrimEnd('\\') + ".new-" + Guid.NewGuid().ToString("N").Substring(0, 8);
        try
        {
            List<string> files = Extract(staging, progress);
            File.WriteAllText(Path.Combine(staging, App.LanguageFile), Texts.Language);
            files.Add(App.LanguageFile);
            var keep = new HashSet<string>(files, StringComparer.OrdinalIgnoreCase);

            if (Directory.Exists(dir)) App.RemoveInstalledFiles(dir, keep);
            Directory.CreateDirectory(dir);
            // Written before moving anything: if we get interrupted, running
            // the installer again can still tell which files are ours.
            File.WriteAllLines(Path.Combine(dir, App.Manifest), files, new UTF8Encoding(false));
            foreach (string relative in files)
            {
                string target = Path.Combine(dir, relative);
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                if (File.Exists(target)) File.Delete(target);
                File.Move(Path.Combine(staging, relative), target);
            }
        }
        finally
        {
            if (Directory.Exists(staging)) Directory.Delete(staging, true);
        }

        if (o.FilesOnly) return;
        string exe = Path.Combine(dir, App.Exe);
        Shell.CreateShortcut(App.StartMenuShortcut, exe);
        if (desktopShortcut) Shell.CreateShortcut(App.DesktopShortcut, exe);
        Register(dir, exe);
    }

    static List<string> Extract(string staging, Action<int> progress)
    {
        var files = new List<string>();
        using (Stream payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
        using (var zip = new ZipArchive(payload, ZipArchiveMode.Read))
        {
            long total = 1, done = 0;
            foreach (ZipArchiveEntry entry in zip.Entries) total += entry.Length;
            foreach (ZipArchiveEntry entry in zip.Entries)
            {
                string relative = entry.FullName.Replace('/', '\\');
                if (relative.StartsWith(".\\")) relative = relative.Substring(2);
                if (relative.Length == 0 || relative.EndsWith("\\")) continue;
                string target = Path.GetFullPath(Path.Combine(staging, relative));
                if (!App.IsInside(target, staging)) throw new Exception(Texts.Get("damaged"));
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                entry.ExtractToFile(target);
                files.Add(relative);
                done += entry.Length;
                if (progress != null) progress((int)(done * 100 / total));
            }
        }
        if (!File.Exists(Path.Combine(staging, App.Exe))) throw new Exception(Texts.Get("damaged"));
        return files;
    }

    static void Register(string dir, string exe)
    {
        long size = 0;
        foreach (string f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
        {
            size += new FileInfo(f).Length;
        }
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(App.UninstallKey))
        {
            string uninstaller = "\"" + Path.Combine(dir, App.Uninstaller) + "\"";
            key.SetValue("DisplayName", App.Title);
            key.SetValue("DisplayVersion", FileVersionInfo.GetVersionInfo(exe).ProductVersion ?? "");
            key.SetValue("DisplayIcon", exe);
            key.SetValue("InstallLocation", dir);
            key.SetValue("UninstallString", uninstaller);
            key.SetValue("QuietUninstallString", uninstaller + " --silent");
            key.SetValue("EstimatedSize", (int)(size / 1024), RegistryValueKind.DWord);
            key.SetValue("NoModify", 1, RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        }
    }
}

class InstallForm : Form
{
    public bool Installed;
    readonly Options options;
    readonly ComboBox languages = new ComboBox();
    readonly Label text = new Label();
    readonly CheckBox desktop = new CheckBox();
    readonly ProgressBar bar = new ProgressBar();
    readonly Button action = new Button();
    bool busy;

    public InstallForm(Options o)
    {
        options = o;
        Text = App.Title;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Segoe UI", 10f);
        AutoScaleDimensions = new SizeF(96f, 96f);
        AutoScaleMode = AutoScaleMode.Dpi;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(480, 320);

        languages.SetBounds(276, 20, 180, 28);
        languages.DropDownStyle = ComboBoxStyle.DropDownList;
        var codes = new List<string>(Texts.Languages);
        codes.Sort((a, b) => string.Compare(
            Texts.NameOf(a), Texts.NameOf(b), StringComparison.InvariantCultureIgnoreCase));
        foreach (string code in codes) languages.Items.Add(Texts.NameOf(code));
        languages.SelectedIndex = codes.IndexOf(Texts.Language);
        languages.SelectedIndexChanged += (s, e) =>
        {
            Texts.Use(codes[languages.SelectedIndex]);
            Translate();
        };
        text.SetBounds(24, 62, 432, 150);
        desktop.SetBounds(24, 218, 432, 26);
        desktop.Checked = true;
        bar.SetBounds(24, 222, 432, 18);
        bar.Visible = false;
        action.SetBounds(276, 266, 180, 34);
        action.Click += OnAction;
        AcceptButton = action;
        Controls.AddRange(new Control[] { languages, text, desktop, bar, action });
        Translate();
        FormClosing += (s, e) => { if (busy) e.Cancel = true; };
    }

    void Translate()
    {
        // only the texts are mirrored: the layout has nothing to swap
        RightToLeft direction = Texts.RightToLeft ? RightToLeft.Yes : RightToLeft.No;
        text.RightToLeft = desktop.RightToLeft = direction;
        text.Text = Installed
            ? Texts.Get("done")
            : Texts.Get("intro") + "\n\n\u200e" + options.Dir;
        desktop.Text = Texts.Get("desktop");
        action.Text = Texts.Get(Installed ? "open" : "install");
    }

    void OnAction(object sender, EventArgs e)
    {
        if (Installed)
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = Path.Combine(options.Dir, App.Exe),
                WorkingDirectory = options.Dir,
                UseShellExecute = true,
            });
            Close();
            return;
        }

        busy = true;
        action.Enabled = false;
        desktop.Visible = false;
        languages.Enabled = false;
        bar.Visible = true;
        bool wantsDesktop = desktop.Checked;
        var worker = new System.ComponentModel.BackgroundWorker { WorkerReportsProgress = true };
        int last = -1;
        worker.DoWork += (s, a) => Program.Install(options, wantsDesktop, p =>
        {
            if (p != last) { last = p; worker.ReportProgress(p); }
        });
        worker.ProgressChanged += (s, a) => bar.Value = Math.Min(100, a.ProgressPercentage);
        worker.RunWorkerCompleted += (s, a) =>
        {
            busy = false;
            action.Enabled = true;
            bar.Visible = false;
            if (a.Error != null)
            {
                desktop.Visible = true;
                languages.Enabled = true;
                Message.Show(a.Error.Message, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            Installed = true;
            languages.Visible = false;
            Translate();
        };
        worker.RunWorkerAsync();
    }
}

#endif

// Shortcuts carry the AppUserModelID, which Windows needs to group the
// app's windows under them and to show its notifications.
static class Shell
{
    public static void CreateShortcut(string path, string target)
    {
        var link = (IShellLinkW)new ShellLink();
        link.SetPath(target);
        link.SetWorkingDirectory(Path.GetDirectoryName(target));
        link.SetIconLocation(target, 0);

        var store = (IPropertyStore)link;
        var key = new PropertyKey
        {
            FormatId = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"),
            PropertyId = 5,
        };
        var value = new PropVariant
        {
            Type = 31, // VT_LPWSTR
            Pointer = Marshal.StringToCoTaskMemUni(App.AppUserModelId),
        };
        try
        {
            store.SetValue(ref key, ref value);
            store.Commit();
        }
        finally
        {
            Marshal.FreeCoTaskMem(value.Pointer);
        }
        ((IPersistFile)link).Save(path, true);
    }

    // A shortcut with our name may well belong to something else
    public static void DeleteShortcutTo(string path, string dir)
    {
        if (!File.Exists(path)) return;
        var link = (IShellLinkW)new ShellLink();
        ((IPersistFile)link).Load(path, 0);
        var target = new StringBuilder(1024);
        link.GetPath(target, target.Capacity, IntPtr.Zero, 0);
        if (target.Length > 0 && App.IsInside(target.ToString(), dir)) File.Delete(path);
    }

    [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
    class ShellLink { }

    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellLinkW
    {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int max, IntPtr data, uint flags);
        void GetIDList(out IntPtr idList);
        void SetIDList(IntPtr idList);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder name, int max);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string name);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder dir, int max);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string dir);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder args, int max);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
        void GetHotkey(out short hotkey);
        void SetHotkey(short hotkey);
        void GetShowCmd(out int showCmd);
        void SetShowCmd(int showCmd);
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int max, out int icon);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int icon);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
        void Resolve(IntPtr hwnd, uint flags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string file);
    }

    [ComImport, Guid("0000010B-0000-0000-C000-000000000046"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPersistFile
    {
        void GetClassID(out Guid classId);
        [PreserveSig] int IsDirty();
        void Load([MarshalAs(UnmanagedType.LPWStr)] string path, uint mode);
        void Save([MarshalAs(UnmanagedType.LPWStr)] string path, [MarshalAs(UnmanagedType.Bool)] bool remember);
        void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string path);
        void GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string path);
    }

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore
    {
        void GetCount(out uint count);
        void GetAt(uint index, out PropertyKey key);
        void GetValue(ref PropertyKey key, out PropVariant value);
        void SetValue(ref PropertyKey key, ref PropVariant value);
        void Commit();
    }

    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    struct PropertyKey
    {
        public Guid FormatId;
        public uint PropertyId;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct PropVariant
    {
        public ushort Type;
        public ushort Reserved1, Reserved2, Reserved3;
        public IntPtr Pointer;
        public IntPtr Extra;
    }
}
