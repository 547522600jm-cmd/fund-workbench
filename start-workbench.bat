@echo off
chcp 65001 >nul
set PORT=8765
REM 用脚本自身所在目录，复制到其他盘/目录都能用
set DIR=%~dp0

REM 自动探测 node：优先系统 PATH，其次 WorkBuddy managed node（用户名无关）
set "NODE="
where node >nul 2>&1
if %errorlevel%==0 (
  set "NODE=node"
) else (
  if exist "%USERPROFILE%\.workbuddy\binaries\node\versions\22.22.2\node.exe" (
    set "NODE=%USERPROFILE%\.workbuddy\binaries\node\versions\22.22.2\node.exe"
  )
)
if not defined NODE (
  echo [错误] 未找到 node。请先安装 Node.js 22+，或先打开一次 WorkBuddy 让其安装 managed node。
  pause
  exit /b 1
)

REM 检测端口是否已有服务在运行
netstat -an | findstr ":%PORT%" >nul
if errorlevel 1 (
  echo 正在启动基金投研工作台（%DIR%server.js）...
  start "" /min %NODE% "%DIR%server.js"
  timeout /t 2 >nul
) else (
  echo 服务已在运行（http://localhost:%PORT%/）
)

REM 打开默认浏览器
start "" http://localhost:%PORT%/
exit
