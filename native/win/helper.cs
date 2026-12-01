// MYSTICA — componente nativo per Windows.
//
// 1) Rileva il gesto ALT + tasto destro TENUTO PREMUTO sopra un file di Esplora file / Desktop.
//    Il clic destro viene trattenuto: se il gesto non si completa (rilascio rapido o trascinamento)
//    viene restituito identico al sistema, quindi il normale menù contestuale continua a funzionare.
// 2) Legge (in sola lettura) i percorsi dei file selezionati tramite l'automazione della Shell.
//
// Non registra la tastiera, non legge né modifica alcun file. Protocollo su stdin/stdout:
//   SEL x y fg   →  @@MYSTICA@@["C:\\percorso", ...]
//   CFG ms tol   →  imposta durata della pressione e tolleranza di movimento
//   (evento)     →  @@MYSTICA@@HOLD x y
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

public static class Helper
{
    const string MARK = "@@MYSTICA@@";
    const int WH_MOUSE_LL = 14, WM_MOUSEMOVE = 0x200, WM_RBUTTONDOWN = 0x204, WM_RBUTTONUP = 0x205;
    const uint ME_RIGHTDOWN = 0x0008, ME_RIGHTUP = 0x0010;
    static readonly UIntPtr OURS = new UIntPtr(0x4D595354u); // contrassegno dei clic restituiti da noi

    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] struct MSLL { public POINT pt; public uint mouseData; public uint flags; public uint time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public POINT pt; }
    delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);

    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, HookProc proc, IntPtr mod, uint thread);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr child, string cls, string title);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);

    static HookProc keep;
    static IntPtr hook;
    static Timer timer;
    static readonly object gate = new object();
    // 0 = inattivo, 1 = clic trattenuto in attesa, 2 = gesto riconosciuto (ignora il rilascio), 3 = verifica in corso
    static int phase;
    static bool upSeen;
    static int ox, oy;
    static int holdMs = 500, tol = 14;

    static string ClassOf(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
    static IntPtr RootAt(int x, int y) { POINT p; p.X = x; p.Y = y; return GetAncestor(WindowFromPoint(p), 2); }
    static bool IsShellClass(string c) { return c == "CabinetWClass" || c == "ExploreWClass" || c == "Progman" || c == "WorkerW"; }

    static System.IO.StreamWriter stdout;
    static void Emit(string body) { lock (gateOut) { stdout.WriteLine(MARK + body); stdout.Flush(); } }
    static readonly object gateOut = new object();

    static void Replay(bool withUp)
    {
        ThreadPool.QueueUserWorkItem(delegate {
            mouse_event(ME_RIGHTDOWN, 0, 0, 0, OURS);
            if (withUp) { Thread.Sleep(15); mouse_event(ME_RIGHTUP, 0, 0, 0, OURS); }
        });
    }

    static IntPtr Hook(int code, IntPtr w, IntPtr l)
    {
        if (code >= 0)
        {
            var d = (MSLL)Marshal.PtrToStructure(l, typeof(MSLL));
            int msg = (int)w;
            if ((ulong)d.extra.ToInt64() != OURS.ToUInt64()) // ignora i clic restituiti da noi
            {
                lock (gate)
                {
                    if (msg == WM_RBUTTONDOWN)
                    {
                        if (phase == 2) phase = 0;
                        if (phase == 0 && (GetAsyncKeyState(0x12) & 0x8000) != 0 && IsShellClass(ClassOf(RootAt(d.pt.X, d.pt.Y))))
                        {
                            ox = d.pt.X; oy = d.pt.Y; phase = 1; upSeen = false;
                            if (timer != null) timer.Dispose();
                            timer = new Timer(Fire, null, holdMs, Timeout.Infinite);
                            return (IntPtr)1;
                        }
                    }
                    else if (msg == WM_MOUSEMOVE)
                    {
                        if (phase == 1 && (Math.Abs(d.pt.X - ox) > tol || Math.Abs(d.pt.Y - oy) > tol)) { phase = 0; Replay(false); }
                    }
                    else if (msg == WM_RBUTTONUP)
                    {
                        if (phase == 1) { phase = 0; Replay(true); return (IntPtr)1; }
                        if (phase == 2) { phase = 0; return (IntPtr)1; }
                        if (phase == 3) { upSeen = true; return (IntPtr)1; }
                    }
                }
            }
        }
        return CallNextHookEx(hook, code, w, l);
    }

    static void Fire(object state)
    {
        int x, y;
        lock (gate) { if (phase != 1) return; phase = 3; x = ox; y = oy; }
        bool ok = false;
        try { ok = SelectItemAt(x, y); } catch { ok = false; }
        lock (gate)
        {
            if (ok) { phase = upSeen ? 0 : 2; }
            else { phase = 0; Replay(upSeen); }
        }
        if (ok) Emit("HOLD " + x + " " + y);
    }

    // Trova l'elemento-file sotto il cursore; se non è già selezionato lo seleziona (come farebbe il clic destro).
    static bool SelectItemAt(int x, int y)
    {
        AutomationElement el = AutomationElement.FromPoint(new System.Windows.Point(x, y));
        TreeWalker walker = TreeWalker.ControlViewWalker;
        for (int i = 0; i < 10 && el != null; i++)
        {
            ControlType ct = el.Current.ControlType;
            if (ct == ControlType.ListItem || ct == ControlType.DataItem)
            {
                object p;
                if (el.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p))
                {
                    var sel = (SelectionItemPattern)p;
                    if (!sel.Current.IsSelected) sel.Select();
                }
                return true;
            }
            if (ct == ControlType.Window || ct == ControlType.Pane && el.Current.ClassName == "CabinetWClass") break;
            el = walker.GetParent(el);
        }
        return false;
    }

    // ---------- selezione della Shell (thread principale, STA) ----------
    static dynamic shell;

    static List<string> ItemsOf(dynamic view)
    {
        var list = new List<string>();
        dynamic items = view.Document.SelectedItems();
        foreach (dynamic it in items) { string p = it.Path as string; if (!string.IsNullOrEmpty(p)) list.Add(p); }
        return list;
    }

    static List<string> Selection(int x, int y, bool useForeground)
    {
        var none = new List<string>();
        try
        {
            if (shell == null) shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
            IntPtr h = useForeground ? GetForegroundWindow() : RootAt(x, y);
            string cls = ClassOf(h);
            dynamic wins = shell.Windows();
            if (cls == "Progman" || cls == "WorkerW")
            {
                object loc = 0, root = null; int dh = 0;
                dynamic desk = wins.FindWindowSW(ref loc, ref root, 8, out dh, 1);
                return desk == null ? none : ItemsOf(desk);
            }
            if (cls != "CabinetWClass" && cls != "ExploreWClass") return none;
            var tabTitle = new StringBuilder(1024);
            GetWindowText(FindWindowEx(h, IntPtr.Zero, "ShellTabWindowClass", null), tabTitle, 1024);
            string tab = tabTitle.ToString();
            var same = new List<dynamic>();
            foreach (dynamic w in wins) { try { if ((long)w.HWND == h.ToInt64()) same.Add(w); } catch { } }
            dynamic pick = null;
            if (same.Count > 1 && tab.Length > 0)
                foreach (dynamic w in same) { try { string n = w.LocationName as string; if (!string.IsNullOrEmpty(n) && (tab == n || tab.StartsWith(n))) { pick = w; break; } } catch { } }
            if (pick == null)
                foreach (dynamic w in same) { try { if (ItemsOf(w).Count > 0) { pick = w; break; } } catch { } }
            return pick == null ? none : ItemsOf(pick);
        }
        catch { return none; }
    }

    static string Json(List<string> list)
    {
        var sb = new StringBuilder("[");
        for (int i = 0; i < list.Count; i++)
        {
            if (i > 0) sb.Append(',');
            sb.Append('"');
            foreach (char c in list[i])
            {
                if (c == '"' || c == '\\') sb.Append('\\').Append(c);
                else if (c < 0x20 || c > 0x7e) sb.Append("\\u").Append(((int)c).ToString("x4"));
                else sb.Append(c);
            }
            sb.Append('"');
        }
        return sb.Append(']').ToString();
    }

    [STAThread]
    public static void Main(string[] args)
    {
        try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware(); } catch { try { SetProcessDPIAware(); } catch { } }
        stdout = new System.IO.StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        var stdin = new System.IO.StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        bool noHook = args.Length > 0 && args[0] == "--no-hook";
        if (!noHook)
        {
            var t = new Thread(delegate () {
                keep = Hook;
                hook = SetWindowsHookEx(WH_MOUSE_LL, keep, GetModuleHandle(null), 0);
                MSG m;
                while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
            });
            t.IsBackground = true;
            t.Start();
        }
        Emit("READY");
        string line;
        while ((line = stdin.ReadLine()) != null)
        {
            string[] a = line.Trim().Split(' ');
            try
            {
                if (a[0] == "SEL" && a.Length >= 4) Emit(Json(Selection(int.Parse(a[1]), int.Parse(a[2]), a[3] == "1")));
                else if (a[0] == "CFG" && a.Length >= 3) { holdMs = Math.Max(150, int.Parse(a[1])); tol = Math.Max(2, int.Parse(a[2])); }
                else if (a[0] == "QUIT") break;
            }
            catch { if (a[0] == "SEL") Emit("[]"); }
        }
    }
}
