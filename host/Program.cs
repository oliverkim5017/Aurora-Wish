namespace AuroraWish;

internal static class Program
{
    private const string MutexName = @"Local\AuroraWish.Host";
    private const string ShowPreviewEventName = @"Local\AuroraWish.ShowPreview";
    private const string StopEventName = @"Local\AuroraWish.Stop";
    private const int StopTimeoutMilliseconds = 15000;

    [STAThread]
    private static int Main(string[] args)
    {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        var preview = false;
        var autostart = false;
        var stop = false;
        foreach (var arg in args)
        {
            if (arg.Equals("--stop", StringComparison.OrdinalIgnoreCase)) stop = true;
            else if (arg.Equals("--preview", StringComparison.OrdinalIgnoreCase)) preview = true;
            else if (arg.Equals("--autostart", StringComparison.OrdinalIgnoreCase)) autostart = true;
        }

        if (stop) return StopRunningHost();

        bool createdNew;
        using var mutex = new Mutex(true, MutexName, out createdNew);
        if (!createdNew)
        {
            if (!autostart)
            {
                try
                {
                    using var showEvent = EventWaitHandle.OpenExisting(ShowPreviewEventName);
                    showEvent.Set();
                }
                catch (Exception) { /* host is starting or exiting */ }
            }
            return 0;
        }

        using var showPreviewEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ShowPreviewEventName);
        using var stopEvent = new EventWaitHandle(false, EventResetMode.AutoReset, StopEventName);

        try
        {
            using var app = new HostApplication(showPreviewEvent, stopEvent, preview && !autostart, autostart);
            Application.Run(app);
            return app.ExitCode;
        }
        catch (Exception ex)
        {
            try
            {
                MessageBox.Show(
                    "Aurora Wish couldn't start.\n\n" + ex.Message +
                    "\n\nAurora Wish needs the Microsoft Edge WebView2 Runtime (installed on most Windows 10 and 11 PCs).",
                    "Aurora Wish", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            catch { /* ignore */ }
            return 1;
        }
    }

    /// <summary>
    /// Signals the running host to stop and waits for its process to exit, or for a
    /// bounded timeout. Returns 0 when no host was running or it exited in time, and 1
    /// when the host did not exit before the timeout. Waiting for the host to exit
    /// lets stop callers replace or delete the executable as soon as this returns.
    /// </summary>
    private static int StopRunningHost()
    {
        var deadline = Environment.TickCount64 + StopTimeoutMilliseconds;
        var signaled = false;
        try
        {
            using var stopEvent = EventWaitHandle.OpenExisting(StopEventName);
            stopEvent.Set();
            signaled = true;
        }
        catch (WaitHandleCannotBeOpenedException) { /* no host or host not ready yet */ }
        catch (Exception) { /* nothing to stop */ }

        // The host owns the single-instance mutex from startup until its process exits.
        // Waiting on it waits for host shutdown itself, not just for the stop signal.
        Mutex? hostMutex = null;
        try { Mutex.TryOpenExisting(MutexName, out hostMutex); }
        catch (Exception) { /* host exiting or access denied */ }
        using (hostMutex)
        {
            if (hostMutex == null) return 0;

            var acquired = false;
            while (!acquired)
            {
                if (!signaled)
                {
                    try
                    {
                        using var stopEvent = EventWaitHandle.OpenExisting(StopEventName);
                        stopEvent.Set();
                        signaled = true;
                    }
                    catch (WaitHandleCannotBeOpenedException) { /* host still starting or already exiting */ }
                    catch (Exception) { }
                }

                var remaining = deadline - Environment.TickCount64;
                if (remaining <= 0) return 1;
                // Without a published stop event, poll briefly so a host that is still
                // starting gets signalled as soon as its event appears.
                var wait = signaled ? (int)Math.Min(remaining, int.MaxValue) : (int)Math.Min(remaining, 50);
                try { acquired = hostMutex.WaitOne(wait); }
                catch (AbandonedMutexException) { acquired = true; /* host terminated */ }
                catch (Exception) { return 1; }
                if (!acquired && signaled) return 1;
            }

            try { hostMutex.ReleaseMutex(); } catch (Exception) { /* not owned */ }
            return 0;
        }
    }
}
