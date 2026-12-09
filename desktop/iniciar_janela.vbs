' Inicia a janela PyQt na bandeja, destacada do terminal que chamou o launcher.
' Usado por ABRIR_JANELA.bat.
Option Explicit

Dim fso, shell, root, pythonw, script, comando

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
pythonw = root & "\.venv\Scripts\pythonw.exe"
script = root & "\desktop\herojuvicks_qt.py"

If Not fso.FileExists(pythonw) Then
    WScript.Quit 2
End If

If Not fso.FileExists(script) Then
    WScript.Quit 3
End If

comando = Chr(34) & pythonw & Chr(34) & " " & Chr(34) & script & Chr(34) & " --tray"

shell.CurrentDirectory = root
shell.Run comando, 1, False
WScript.Quit 0
