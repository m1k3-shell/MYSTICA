// MYSTICA — componente nativo per Windows.
//
// 1) Legge (in sola lettura) i percorsi dei file selezionati in Esplora file / sul Desktop.
// 2) Segnala quando Esplora file o il Desktop passano in primo piano, così la scorciatoia
//    di MYSTICA è attiva solo lì e non entra in conflitto con gli altri programmi.
//
// Non intercetta mouse né tastiera, non legge né modifica alcun file. Protocollo stdin/stdout:
//   SEL x y fg   →  @@MYSTICA@@["C:\\percorso", ...]   (fg=1: finestra in primo piano)
//   (evento)     →  @@MYSTICA@@FG 1 | @@MYSTICA@@FG 0
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class Helper
{
    const string MARK = "@@MYSTICA@@";
    const uint EVENT_SYSTEM_FOREGROUND = 3, WINEVENT_OUTOFCONTEXT = 0;

    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public POINT pt; }
    delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time);

    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventProc proc, uint pid, uint tid, uint flags);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr child, string cls, string title);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);

    static WinEventProc keep;
    static System.IO.StreamWriter stdout;
    static readonly object gateOut = new object();
    static int lastFg = -1;
    static bool debug;

    static string ClassOf(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
    static IntPtr RootAt(int x, int y) { POINT p; p.X = x; p.Y = y; return GetAncestor(WindowFromPoint(p), 2); }
    static bool IsShellClass(string c) { return c == "CabinetWClass" || c == "ExploreWClass" || c == "Progman" || c == "WorkerW"; }
    static void Emit(string body) { lock (gateOut) { stdout.WriteLine(MARK + body); stdout.Flush(); } }

    static void ReportForeground(IntPtr h)
    {
        int now = IsShellClass(ClassOf(h)) ? 1 : 0;
        lock (gateOut) { if (now == lastFg) return; lastFg = now; }
        Emit("FG " + now);
    }

    static void OnForeground(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time)
    {
        try { ReportForeground(GetAncestor(hwnd, 2)); } catch { }
    }

    // Rete di sicurezza: ricontrolla periodicamente la finestra in primo piano.
    static Timer poll;
    static void Poll(object o) { try { ReportForeground(GetForegroundWindow()); } catch { } }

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
        catch (Exception e) { if (debug) Emit("ERR " + e.Message.Replace('\n', ' ')); return none; }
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
        debug = args.Length > 0 && args[0] == "--debug";
        var t = new Thread(delegate () {
            keep = OnForeground;
            SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, keep, 0, 0, WINEVENT_OUTOFCONTEXT);
            MSG m;
            while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
        });
        t.IsBackground = true;
        t.Start();
        Emit("READY");
        poll = new Timer(Poll, null, 0, 350);
        string line;
        while ((line = stdin.ReadLine()) != null)
        {
            string[] a = line.Trim().Split(' ');
            try
            {
                if (a[0] == "SEL" && a.Length >= 4)
                {
                    bool fg = a[3] == "1";
                    if (fg && !IsShellClass(ClassOf(GetForegroundWindow()))) Emit("null"); // non è Esplora file né il Desktop
                    else Emit(Json(Selection(int.Parse(a[1]), int.Parse(a[2]), fg)));
                }
                else if (a[0] == "QUIT") break;
            }
            catch { if (a[0] == "SEL") Emit("[]"); }
        }
    }
}
