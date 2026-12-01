// MYSTICA — componente nativo per Windows.
//
// 1) Riconosce il gesto «TAB tenuto premuto + clic destro» sopra un file di Esplora file / Desktop.
//    - Della tastiera viene esaminato SOLO il tasto Tab, e solo mentre Esplora file o il Desktop
//      sono in primo piano. Nessun altro tasto viene letto, registrato o modificato.
//    - Se Tab viene premuto e rilasciato senza clic destro, viene restituito identico al sistema:
//      il normale uso di Tab continua a funzionare. Alt+Tab, Ctrl+Tab e Shift+Tab non sono toccati.
// 2) Legge (in sola lettura) i percorsi dei file selezionati tramite l'automazione della Shell.
// 3) Segnala quando Esplora file o il Desktop passano in primo piano (per la scorciatoia facoltativa).
//
// Protocollo su stdin/stdout:
//   SEL x y fg   →  @@MYSTICA@@["C:\\percorso", ...]   (null se fg=1 e non è Esplora file/Desktop)
//   (eventi)     →  @@MYSTICA@@GESTURE x y   ·   @@MYSTICA@@FG 1|0   ·   @@MYSTICA@@LOG testo
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

public static class Helper
{
    const string MARK = "@@MYSTICA@@";
    const int WH_KEYBOARD_LL = 13, WH_MOUSE_LL = 14;
    const int WM_KEYDOWN = 0x100, WM_KEYUP = 0x101, WM_SYSKEYUP = 0x105, WM_RBUTTONDOWN = 0x204, WM_RBUTTONUP = 0x205;
    const int VK_TAB = 0x09, VK_SHIFT = 0x10, VK_CONTROL = 0x11, VK_MENU = 0x12, VK_LWIN = 0x5B, VK_RWIN = 0x5C;
    const uint EVENT_SYSTEM_FOREGROUND = 3;
    static readonly UIntPtr OURS = new UIntPtr(0x4D595354u); // contrassegno degli eventi restituiti da noi

    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] struct MSLL { public POINT pt; public uint mouseData; public uint flags; public uint time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct KBLL { public uint vk; public uint scan; public uint flags; public uint time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public POINT pt; }
    delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
    delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time);

    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, HookProc proc, IntPtr mod, uint thread);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventProc proc, uint pid, uint tid, uint flags);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr child, string cls, string title);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);

    static HookProc keepKey, keepMouse;
    static WinEventProc keepFg;
    static IntPtr hookKey, hookMouse;
    static System.IO.StreamWriter stdout;
    static readonly object gateOut = new object();
    static readonly object gate = new object();
    static int lastFg = -1;
    // Stato di Tab: 0 = libero, 1 = trattenuto in attesa (non ancora usato), 2 = usato per il gesto
    static int tab;
    static int tabSince;
    static bool swallowRightUp;

    static string ClassOf(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
    static IntPtr RootAt(int x, int y) { POINT p; p.X = x; p.Y = y; return GetAncestor(WindowFromPoint(p), 2); }
    static bool IsShellClass(string c) { return c == "CabinetWClass" || c == "ExploreWClass" || c == "Progman" || c == "WorkerW"; }
    static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
    static void Emit(string body) { lock (gateOut) { stdout.WriteLine(MARK + body); stdout.Flush(); } }
    static bool IsOurs(IntPtr extra) { return (ulong)extra.ToInt64() == OURS.ToUInt64(); }

    static void ReplayTab()
    {
        ThreadPool.QueueUserWorkItem(delegate {
            keybd_event(VK_TAB, 0x0F, 0, OURS);
            Thread.Sleep(10);
            keybd_event(VK_TAB, 0x0F, 2, OURS);
        });
    }

    static IntPtr KeyHook(int code, IntPtr w, IntPtr l)
    {
        if (code >= 0)
        {
            var d = (KBLL)Marshal.PtrToStructure(l, typeof(KBLL));
            int msg = (int)w;
            if (!IsOurs(d.extra))
            {
                lock (gate)
                {
                    if (tab != 0 && Environment.TickCount - tabSince > 8000) tab = 0; // stato rimasto appeso: azzera
                    if (d.vk == VK_TAB)
                    {
                        if (msg == WM_KEYDOWN)
                        {
                            if (tab != 0) return (IntPtr)1; // ripetizione automatica mentre è tenuto
                            bool mods = Down(VK_CONTROL) || Down(VK_SHIFT) || Down(VK_MENU) || Down(VK_LWIN) || Down(VK_RWIN);
                            if (!mods && IsShellClass(ClassOf(GetForegroundWindow())))
                            {
                                tab = 1; tabSince = Environment.TickCount;
                                return (IntPtr)1;
                            }
                        }
                        else if (msg == WM_KEYUP || msg == WM_SYSKEYUP)
                        {
                            if (tab == 1) { tab = 0; ReplayTab(); return (IntPtr)1; } // Tab normale: restituito
                            if (tab == 2) { tab = 0; return (IntPtr)1; }               // usato per il gesto
                        }
                    }
                    else if (msg == WM_KEYDOWN && tab == 1)
                    {
                        tab = 0; ReplayTab(); // un altro tasto: non è il gesto, Tab torna al sistema
                    }
                }
            }
        }
        return CallNextHookEx(hookKey, code, w, l);
    }

    static IntPtr MouseHook(int code, IntPtr w, IntPtr l)
    {
        if (code >= 0)
        {
            int msg = (int)w;
            if (msg == WM_RBUTTONDOWN || msg == WM_RBUTTONUP)
            {
                var d = (MSLL)Marshal.PtrToStructure(l, typeof(MSLL));
                if (!IsOurs(d.extra))
                {
                    lock (gate)
                    {
                        if (msg == WM_RBUTTONDOWN)
                        {
                            swallowRightUp = false;
                            if (tab != 0 && IsShellClass(ClassOf(RootAt(d.pt.X, d.pt.Y))))
                            {
                                tab = 2; tabSince = Environment.TickCount; swallowRightUp = true;
                                int x = d.pt.X, y = d.pt.Y;
                                ThreadPool.QueueUserWorkItem(delegate { Gesture(x, y); });
                                return (IntPtr)1;
                            }
                        }
                        else if (swallowRightUp) { swallowRightUp = false; return (IntPtr)1; }
                    }
                }
            }
        }
        return CallNextHookEx(hookMouse, code, w, l);
    }

    static void Gesture(int x, int y)
    {
        bool item = false;
        try { item = SelectItemAt(x, y); } catch (Exception e) { Emit("LOG uia " + e.GetType().Name); }
        Emit("GESTURE " + x + " " + y + " " + (item ? 1 : 0));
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
            if (ct == ControlType.Window) break;
            el = walker.GetParent(el);
        }
        return false;
    }

    // ---------- finestra in primo piano ----------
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
            string title = tabTitle.ToString();
            var same = new List<dynamic>();
            foreach (dynamic w in wins) { try { if ((long)w.HWND == h.ToInt64()) same.Add(w); } catch { } }
            dynamic pick = null;
            if (same.Count > 1 && title.Length > 0)
                foreach (dynamic w in same) { try { string n = w.LocationName as string; if (!string.IsNullOrEmpty(n) && (title == n || title.StartsWith(n))) { pick = w; break; } } catch { } }
            if (pick == null)
                foreach (dynamic w in same) { try { if (ItemsOf(w).Count > 0) { pick = w; break; } } catch { } }
            return pick == null ? none : ItemsOf(pick);
        }
        catch (Exception e) { Emit("LOG sel " + e.GetType().Name + ": " + e.Message.Replace('\r', ' ').Replace('\n', ' ')); return none; }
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
        var t = new Thread(delegate () {
            keepKey = KeyHook; keepMouse = MouseHook; keepFg = OnForeground;
            IntPtr mod = GetModuleHandle(null);
            hookKey = SetWindowsHookEx(WH_KEYBOARD_LL, keepKey, mod, 0);
            hookMouse = SetWindowsHookEx(WH_MOUSE_LL, keepMouse, mod, 0);
            SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, keepFg, 0, 0, 0);
            Emit("LOG hooks key=" + (hookKey != IntPtr.Zero) + " mouse=" + (hookMouse != IntPtr.Zero));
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
                    if (fg && !IsShellClass(ClassOf(GetForegroundWindow()))) Emit("null");
                    else Emit(Json(Selection(int.Parse(a[1]), int.Parse(a[2]), fg)));
                }
                else if (a[0] == "QUIT") break;
            }
            catch { if (a[0] == "SEL") Emit("[]"); }
        }
    }
}
