namespace AuroraWish;

internal static class Program
{
    private const string MutexName = @"Local\AuroraWish.Host";
    private const string ShowPreviewEventName = @"Local\AuroraWish.ShowPreview";
    private const string StopEventName = @"Local\AuroraWish.Stop";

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

        if (stop)
        {
            try
            {
                using var existingStopEvent = EventWaitHandle.OpenExisting(StopEventName);
                existingStopEvent.Set();
            }
            catch (WaitHandleCannotBeOpenedException) { /* no host running */ }
            catch (Exception) { /* nothing to stop */ }
            return 0;
        }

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
}
