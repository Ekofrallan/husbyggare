@echo off
rem Hamtar senaste versionen fran GitHub och bygger om Husbyggare-containern.
rem Husen i mappen data paverkas inte.
cd /d "%~dp0"
git pull
docker compose up -d --build
echo.
echo Klart. Husbyggare finns pa http://%COMPUTERNAME%:3002
pause
