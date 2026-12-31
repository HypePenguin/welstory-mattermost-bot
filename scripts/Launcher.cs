using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class Launcher
{
    [STAThread]
    public static int Main(string[] args)
    {
        bool sync = args.Length == 1 && args[0] == "--sync";
        string root = AppDomain.CurrentDomain.BaseDirectory;
        string bin = Path.Combine(root, ".local", "bin");
        var start = new ProcessStartInfo
        {
            FileName = Path.Combine(bin, "node.exe"),
            WorkingDirectory = root,
            Arguments = sync ? "scripts/sync.ts" : "scripts/dashboard.ts",
            UseShellExecute = false,
            CreateNoWindow = true
        };
        start.EnvironmentVariables["LUNCH_GH"] = Path.Combine(bin, "gh.exe");
        try
        {
            using (var process = Process.Start(start))
            {
                process.WaitForExit();
                if (process.ExitCode == 0 || sync) return process.ExitCode;
            }
        }
        catch (Exception ex)
        {
            if (sync) return 1;
            MessageBox.Show(ex.Message, "점심봇 관제");
            return 1;
        }
        MessageBox.Show("대시보드 실행에 실패했습니다. Node.js와 프로젝트 파일을 확인하세요.", "점심봇 관제");
        return 1;
    }
}
