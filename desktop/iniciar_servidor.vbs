' Inicia o backend HeroJuvicks escondido, com logs em desktop\logs.
' Usado por ABRIR_JANELA.bat. O processo e destacado do terminal que o chamou.
Option Explicit

Dim fso, shell, root, python, backend, logDir, logOut, logErr, comando

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
python = root & "\backend\.venv\Scripts\python.exe"
backend = root & "\backend"
logDir = root & "\desktop\logs"
logOut = logDir & "\servidor.log"
logErr = logDir & "\servidor_erro.log"

If Not fso.FolderExists(logDir) Then fso.CreateFolder(logDir)

If Not fso.FileExists(python) Then
    WScript.Quit 2
End If

comando = "cmd /c " & Chr(34) & Chr(34) & python & Chr(34) & _
          " -u -m uvicorn main:app --host 0.0.0.0 --port 7777" & _
          " > " & Chr(34) & logOut & Chr(34) & _
          " 2> " & Chr(34) & logErr & Chr(34) & Chr(34)

shell.CurrentDirectory = backend
shell.Run comando, 0, False
WScript.Quit 0
