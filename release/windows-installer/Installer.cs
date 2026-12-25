// Per-user installer and uninstaller for the packaged Windows app.
//
// Compiled twice by build.mjs with the C# compiler that ships with Windows
// (C# 5 syntax only): once with the UNINSTALLER symbol, and once with the app
// embedded as a zip resource.
//
// Never touches the app's data (%APPDATA%\kitch): library, saved logins and
// installed games survive upgrades and uninstalls.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("kitch")]
[assembly: AssemblyProduct("kitch")]
[assembly: AssemblyDescription("kitch (modificación no oficial de itch)")]

static class App
{
    public const string Name = "kitch";
    public const string Title = "kitch (versión no oficial)";
    public const string Exe = "kitch.exe";
    public const string Uninstaller = "desinstalar.exe";
    // Lists every file we installed, so that upgrading and uninstalling only
    // ever delete our own files.
    public const string Manifest = "installed-files.txt";
    public const string AppUserModelId = "io.itch.kitch";
    public const string UninstallKey =
        @"Software\Microsoft\Windows\CurrentVersion\Uninstall\kitch-external";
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
            else throw new ArgumentException("Opción desconocida: " + args[i]);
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
                if (!File.Exists(Path.Combine(dir, App.Manifest)))
                {
                    throw new Exception("No encuentro la lista de archivos instalados en " + dir);
                }
                if (App.IsRunning(dir))
                {
                    throw new Exception("kitch está abierta. Ciérrala del todo y vuelve a intentarlo.");
                }
                if (!silent && MessageBox.Show(
                    "¿Quieres desinstalar kitch?\n\nTus juegos instalados, tu sesión y tus " +
                    "ajustes no se borran.",
                    App.Title, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
                {
                    return 1;
                }
                // A running program can't delete itself: continue from a copy.
                string copy = Path.Combine(
                    Path.GetTempPath(), "kitch-uninstall-" + Guid.NewGuid().ToString("N") + ".exe");
                File.Copy(self, copy);
                Process.Start(new ProcessStartInfo
                {
                    FileName = copy,
                    Arguments = "--from-temp --dir \"" + dir + "\"" +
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
                MessageBox.Show(
                    "kitch se ha desinstalado." + (Directory.Exists(o.Dir)
                        ? "\n\nHe dejado los archivos que no eran de kitch en:\n" + o.Dir : ""),
                    App.Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            return 0;
        }
        catch (Exception e)
        {
            if (silent) Console.Error.WriteLine(e);
            else MessageBox.Show(e.Message, App.Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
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
            else MessageBox.Show(e.Message, App.Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 2;
        }
    }

    public static void Install(Options o, bool desktopShortcut, Action<int> progress)
    {
        string dir = o.Dir;
        if (App.IsRunning(dir))
        {
            throw new Exception("kitch está abierta. Ciérrala del todo y vuelve a intentarlo.");
        }
        if (Directory.Exists(dir) && Directory.GetFileSystemEntries(dir).Length > 0 &&
            !File.Exists(Path.Combine(dir, App.Manifest)))
        {
            throw new Exception("La carpeta ya existe y contiene otras cosas:\n" + dir);
        }

        // Unpack next to the final folder first, so that running out of disk
        // space or a damaged installer can't break an existing install.
        string staging = dir.TrimEnd('\\') + ".new-" + Guid.NewGuid().ToString("N").Substring(0, 8);
        try
        {
            List<string> files = Extract(staging, progress);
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
                if (!App.IsInside(target, staging)) throw new Exception("Instalador dañado");
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                entry.ExtractToFile(target);
                files.Add(relative);
                done += entry.Length;
                if (progress != null) progress((int)(done * 100 / total));
            }
        }
        if (!File.Exists(Path.Combine(staging, App.Exe))) throw new Exception("Instalador dañado");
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
    readonly Label text = new Label();
    readonly CheckBox desktop = new CheckBox();
    readonly ProgressBar bar = new ProgressBar();
    readonly Button action = new Button();
    bool busy;

    public InstallForm(Options o)
    {
        options = o;
        Text = "Instalar " + App.Title;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Segoe UI", 10f);
        AutoScaleDimensions = new SizeF(96f, 96f);
        AutoScaleMode = AutoScaleMode.Dpi;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(480, 270);

        text.SetBounds(24, 20, 432, 136);
        text.Text = "Se instalará kitch, una modificación no oficial de itch con buscador y " +
            "descargas externas. Tu itch original no se toca.\n\n" + o.Dir;
        desktop.SetBounds(24, 164, 432, 26);
        desktop.Text = "Crear un acceso directo en el escritorio";
        desktop.Checked = true;
        bar.SetBounds(24, 168, 432, 18);
        bar.Visible = false;
        action.SetBounds(336, 216, 120, 34);
        action.Text = "Instalar";
        action.Click += OnAction;
        AcceptButton = action;
        Controls.AddRange(new Control[] { text, desktop, bar, action });
        FormClosing += (s, e) => { if (busy) e.Cancel = true; };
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
                MessageBox.Show(this, a.Error.Message, App.Title,
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            Installed = true;
            text.Text = "Listo, kitch está instalada. La encontrarás en el menú Inicio.";
            action.Text = "Abrir kitch";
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
