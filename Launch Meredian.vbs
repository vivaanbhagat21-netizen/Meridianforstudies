Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "c:\Users\Vihaan\Desktop\Meredian (Windows)"
WshShell.Run """node_modules\electron\dist\electron.exe"" .", 0, False
