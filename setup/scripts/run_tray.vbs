' run_tray.vbs
' Executa o tray_app.ps1 sem nenhuma janela de console
Set ws = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
currentDir = fso.GetParentFolderName(WScript.ScriptFullName)
psCommand = "powershell -WindowStyle Hidden -ExecutionPolicy Bypass -NoProfile -File """ & currentDir & "\tray_app.ps1"""
ws.Run psCommand, 0, False
