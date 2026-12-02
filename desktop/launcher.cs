using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Serial Seedata")]
[assembly: System.Reflection.AssemblyDescription("Serial Seedata portable launcher")]
[assembly: System.Reflection.AssemblyProduct("Serial Seedata")]
[assembly: System.Reflection.AssemblyCompany("Serial Seedata contributors")]
[assembly: System.Reflection.AssemblyVersion("2.0.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("2.0.0.0")]

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string core = Path.Combine(baseDir, "SerialSeedataCore.exe");
        if (!File.Exists(core))
        {
            MessageBox.Show(
                "找不到 SerialSeedataCore.exe。\r\n\r\n请确认整个便携文件夹被完整解压，而不是只复制了启动器。",
                "Serial Seedata 启动失败",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            return;
        }

        var start = new ProcessStartInfo
        {
            FileName = core,
            WorkingDirectory = baseDir,
            UseShellExecute = false,
        };
        try
        {
            start.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
        }
        catch
        {
            // Not present or not supported; launching still works.
        }

        var commandLine = new StringBuilder();
        if (Environment.GetEnvironmentVariable("SERIAL_SEEDATA_SANDBOX") == "1")
        {
            // Opt-in to Chromium's OS sandbox. Default is off because some
            // Windows/SBC environments block the sandbox helper at startup.
        }
        else
        {
            commandLine.Append("--no-sandbox");
        }
        foreach (string argument in args)
        {
            if (commandLine.Length > 0) commandLine.Append(' ');
            commandLine.Append(Quote(argument));
        }
        start.Arguments = commandLine.ToString();

        try
        {
            Process process = Process.Start(start);
            if (process == null)
            {
                throw new InvalidOperationException("Process.Start returned null.");
            }
            // If the core exits immediately with a Windows breakpoint/crash,
            // surface the code instead of leaving the user with a silent no-op.
            if (process.WaitForExit(2200) && process.ExitCode != 0)
            {
                MessageBox.Show(
                    "界面进程启动失败，退出代码：" + process.ExitCode +
                    "\r\n\r\n请运行同目录的 Debug-Start.cmd 查看详细日志。",
                    "Serial Seedata 启动失败",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
            }
        }
        catch (Exception error)
        {
            MessageBox.Show(
                "无法启动 Serial Seedata。\r\n\r\n" + error.Message +
                "\r\n\r\n请先完整解压 ZIP，并确认文件夹可写。",
                "Serial Seedata 启动失败",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }

    private static string Quote(string value)
    {
        if (value.Length == 0) return "\"\"";
        if (value.IndexOfAny(new[] { ' ', '\t', '\n', '\v', '"' }) < 0) return value;
        var builder = new StringBuilder("\"");
        int slashes = 0;
        foreach (char character in value)
        {
            if (character == '\\')
            {
                slashes++;
                continue;
            }
            if (character == '"')
            {
                builder.Append('\\', slashes * 2 + 1);
                builder.Append('"');
                slashes = 0;
                continue;
            }
            builder.Append('\\', slashes);
            slashes = 0;
            builder.Append(character);
        }
        builder.Append('\\', slashes * 2);
        builder.Append('"');
        return builder.ToString();
    }
}
