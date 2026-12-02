@echo off
rem Startar Husbyggare och öppnar den i webbläsaren. Stäng fönstret för att stoppa.
cd /d "%~dp0"
start "" http://localhost:5173
"C:\Program Files\nodejs\node.exe" node_modules\vite\bin\vite.js --port 5173
