#!/usr/bin/env node
/**
 * 配置或取消 Windows 自动汉化启动项：
 * 1. Windows 任务计划程序开机/登录静默自检（避免被管家软件拦截 Run 注册表项）
 * 2. 生成两段式启动器（先毫秒级校验/必要时补丁，再以正常窗口直接拉起 Antigravity.exe），
 *    并接管桌面、开始菜单与任务栏 Antigravity 快捷方式（保留原启动参数）
 */

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { resolveAntigravityPaths, resolveAntigravityExecutable } from './locate-antigravity.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const action = (argv.find(a => ['enable', 'disable', 'status'].includes(a)) || 'status').toLowerCase();
const noReplaceShortcut = argv.includes('--no-replace-shortcut');
const dirArgs = argv.filter(a => !['enable', 'disable', 'status', '--replace-shortcut', '--no-replace-shortcut'].includes(a));

if (process.platform !== 'win32') {
  console.error('[提示] setup-autostart.mjs 目前仅支持 Windows 自动启动配置。');
  process.exit(1);
}

const TASK_NAME = 'AntigravityZhAutoPatch';
const REG_RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const REG_LENOVO_DISABLED = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\LenovoDisabled';
const REG_VALUE_NAME = 'AntigravityZhAutoPatch';
const startupVbs = path.join(__dirname, 'startup-check.vbs');
const launchVbs = path.join(__dirname, 'launch-antigravity.vbs');
const wscriptExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');

function runPowerShell(psScript, options = {}) {
  const fullScript = "$ProgressPreference = 'SilentlyContinue'\n[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n" + psScript;
  const encoded = Buffer.from(fullScript, 'utf16le').toString('base64');
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], options);
}

function writeVbsUtf16Le(filePath, content) {
  const normalized = content.replace(/\r?\n/g, '\r\n');
  const bom = Buffer.from([0xff, 0xfe]);
  const body = Buffer.from(normalized, 'utf16le');
  fs.writeFileSync(filePath, Buffer.concat([bom, body]));
}

function getSpecialFolder(name) {
  try {
    return runPowerShell(`[Environment]::GetFolderPath('${name}')`, { encoding: 'utf8' }).trim();
  } catch (e) {
    return '';
  }
}

const appDataDir = process.env.APPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Roaming');
const desktopDir = getSpecialFolder('Desktop') || path.join(process.env.USERPROFILE || '', 'Desktop');
const startMenuProgramsDir = getSpecialFolder('Programs') || path.join(appDataDir, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
const taskBarDir = path.join(appDataDir, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');

const desktopAutoLnk = path.join(desktopDir, 'Antigravity (自动汉化).lnk');
const startMenuAutoLnk = path.join(startMenuProgramsDir, 'Antigravity (自动汉化).lnk');

const managedShortcuts = [
  { name: '桌面', lnk: path.join(desktopDir, 'Antigravity.lnk'), bak: path.join(desktopDir, 'Antigravity.orig.bak.lnk'), legacyBak: path.join(desktopDir, 'Antigravity.orig.lnk.bak') },
  { name: '开始菜单', lnk: path.join(startMenuProgramsDir, 'Antigravity.lnk'), bak: path.join(startMenuProgramsDir, 'Antigravity.orig.bak.lnk') },
  { name: '任务栏固定项', lnk: path.join(taskBarDir, 'Antigravity.lnk'), bak: path.join(taskBarDir, 'Antigravity.orig.bak.lnk') }
];

function readShortcutInfo(lnkPath) {
  if (!fs.existsSync(lnkPath)) return null;
  try {
    const ps = `
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut('${lnkPath.replace(/'/g, "''")}')
Write-Output ($sc.TargetPath + [char]9 + $sc.Arguments)
`;
    const out = runPowerShell(ps, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    const [targetPath = '', args = ''] = out.split('\t');
    return { targetPath, args };
  } catch (e) {
    return null;
  }
}

function createShortcut(lnkPath, targetPath, args, iconPath, workingDir, description) {
  const psScript = `
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut('${lnkPath.replace(/'/g, "''")}')
$sc.TargetPath = '${targetPath.replace(/'/g, "''")}'
$sc.Arguments = '${args.replace(/'/g, "''")}'
$sc.WorkingDirectory = '${workingDir.replace(/'/g, "''")}'
$sc.Description = '${description.replace(/'/g, "''")}'
if ('${iconPath.replace(/'/g, "''")}' -ne '') { $sc.IconLocation = '${iconPath.replace(/'/g, "''")},0' }
$sc.Save()
`;
  runPowerShell(psScript, { stdio: 'inherit' });
}

function queryScheduledTask() {
  try {
    runPowerShell(`Get-ScheduledTask -TaskName '${TASK_NAME}' -ErrorAction Stop | Out-Null`, { stdio: 'ignore' });
    return true;
  } catch (e) {
    return false;
  }
}

function registerScheduledTask(vbsPath) {
  const ps = `
$action = New-ScheduledTaskAction -Execute '${wscriptExe.replace(/'/g, "''")}' -Argument '"${vbsPath.replace(/'/g, "''")}"'
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskName '${TASK_NAME}' -Action $action -Trigger $trigger -Settings $settings -Description 'Antigravity 简体中文汉化开机自动检查' -Force | Out-Null
`;
  runPowerShell(ps, { stdio: ['ignore', 'pipe', 'pipe'] });
}

function unregisterScheduledTask() {
  try {
    runPowerShell(`Unregister-ScheduledTask -TaskName '${TASK_NAME}' -Confirm:$false -ErrorAction SilentlyContinue`, { stdio: 'ignore' });
  } catch (e) {}
}

function readRunRegistryValue(key = REG_RUN_KEY) {
  try {
    return execFileSync('reg.exe', ['query', key, '/v', REG_VALUE_NAME], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch (e) {
    return '';
  }
}

function deleteRunRegistryValues() {
  for (const key of [REG_RUN_KEY, REG_LENOVO_DISABLED]) {
    try {
      execFileSync('reg.exe', ['delete', key, '/v', REG_VALUE_NAME, '/f'], { stdio: 'ignore' });
    } catch (e) {}
  }
}

function isWrappedShortcut(lnkPath) {
  const info = readShortcutInfo(lnkPath);
  return Boolean(info && info.args && info.args.includes('launch-antigravity.vbs'));
}

if (action === 'status') {
  const taskExists = queryScheduledTask();
  const regVal = readRunRegistryValue();
  console.log('=== Antigravity 自动汉化状态 ===');
  console.log('- Windows 任务计划程序 (开机/登录自检):', taskExists ? `已启用 (${TASK_NAME})` : '未启用');
  console.log('- 备用 Run 注册表项:', regVal ? `已启用 (${REG_RUN_KEY}\\${REG_VALUE_NAME})` : '未启用');
  console.log('- 开机检查脚本:', fs.existsSync(startupVbs) ? startupVbs : '未生成');
  console.log('- 桌面「Antigravity (自动汉化)」快捷方式:', fs.existsSync(desktopAutoLnk) ? desktopAutoLnk : '未创建');
  for (const item of managedShortcuts) {
    if (fs.existsSync(item.lnk)) {
      console.log(`- ${item.name}原「Antigravity」快捷方式已接管:`, isWrappedShortcut(item.lnk) ? '是' : '否');
    }
  }
  process.exit(0);
}

if (action === 'disable') {
  unregisterScheduledTask();
  console.log(`✓ 已移除 Windows 任务计划: ${TASK_NAME}`);
  deleteRunRegistryValues();

  for (const p of [startupVbs, launchVbs, desktopAutoLnk, startMenuAutoLnk]) {
    if (fs.existsSync(p)) {
      try {
        fs.unlinkSync(p);
        console.log('✓ 已移除:', p);
      } catch (e) {}
    }
  }
  for (const item of managedShortcuts) {
    const bakToUse = fs.existsSync(item.bak) ? item.bak : (item.legacyBak && fs.existsSync(item.legacyBak) ? item.legacyBak : '');
    if (bakToUse) {
      try {
        fs.copyFileSync(bakToUse, item.lnk);
        fs.unlinkSync(bakToUse);
        if (item.legacyBak && fs.existsSync(item.legacyBak)) fs.unlinkSync(item.legacyBak);
        console.log(`✓ 已还原${item.name}原版 Antigravity 快捷方式`);
      } catch (e) {}
    }
  }
  console.log('[完成] 已关闭开机及启动自动汉化。');
  process.exit(0);
}

// enable
const { installDir } = resolveAntigravityPaths(dirArgs);
const antigravityExe = resolveAntigravityExecutable(installDir);
if (!antigravityExe) {
  console.error('[错误] 未找到 Antigravity.exe: ' + installDir);
  process.exit(1);
}
const nodeExe = process.execPath;
const applyScript = path.join(__dirname, 'apply-antigravity-zh.mjs');
const dirFlag = dirArgs.length > 0 ? ` --dir "${installDir}"` : '';
const dirFlagVbs = dirFlag.replace(/"/g, '""');

// 迁移旧版桌面 .orig.lnk.bak 备份命名并提取原快捷方式参数（如 --remote-debugging-port=0）
let preservedArgs = '';
for (const item of managedShortcuts) {
  if (item.legacyBak && fs.existsSync(item.legacyBak) && !fs.existsSync(item.bak)) {
    try { fs.renameSync(item.legacyBak, item.bak); } catch (e) {}
  }
  const curInfo = readShortcutInfo(item.lnk);
  if (curInfo && curInfo.targetPath && curInfo.targetPath.toLowerCase().endsWith('antigravity.exe')) {
    if (!preservedArgs && curInfo.args) preservedArgs = curInfo.args;
    if (!fs.existsSync(item.bak)) {
      try { fs.copyFileSync(item.lnk, item.bak); } catch (e) {}
    }
  } else if (!preservedArgs && fs.existsSync(item.bak)) {
    const bakInfo = readShortcutInfo(item.bak);
    if (bakInfo && bakInfo.args) preservedArgs = bakInfo.args;
  }
}

const preservedArgsVbs = preservedArgs ? (' ' + preservedArgs.replace(/"/g, '""')) : '';

// 1. 生成开机登录静默自检脚本，优先通过 Windows 任务计划程序注册（不受电脑管家拦截）
const startupContent = `Set shell = CreateObject("WScript.Shell")
cmd = """${nodeExe}"" ""${applyScript}""${dirFlagVbs} --if-needed --quiet --kill"
shell.Run cmd, 0, False
`;
writeVbsUtf16Le(startupVbs, startupContent);

deleteRunRegistryValues();
try {
  registerScheduledTask(startupVbs);
  console.log(`✓ 已启用 Windows 任务计划开机自检 (${TASK_NAME})`);
} catch (taskErr) {
  const runCmdValue = `"${wscriptExe}" "${startupVbs}"`;
  execFileSync('reg.exe', ['add', REG_RUN_KEY, '/v', REG_VALUE_NAME, '/t', 'REG_SZ', '/d', runCmdValue, '/f'], {
    stdio: 'inherit'
  });
  console.log(`✓ 已启用 Windows Run 注册表开机自检 (${REG_RUN_KEY}\\${REG_VALUE_NAME})`);
}

// 2. 生成两段式启动器脚本：
//    - 先静默执行 --check-only（已汉化时约 100ms 返回 0，零感知秒开）
//    - 仅当需要重新汉化时（返回非 0），最小化显示补丁进度窗口等待完成，随后由 wscript 直接以正常窗口拉起 Antigravity.exe
const launchContent = `Set shell = CreateObject("WScript.Shell")
nodeExe = "${nodeExe}"
applyJs = "${applyScript}"
appExe = "${antigravityExe}"
baseArgs = "${preservedArgsVbs}"

extraArgs = ""
For Each a In WScript.Arguments
  extraArgs = extraArgs & " """ & a & """"
Next

checkCmd = """" & nodeExe & """ """ & applyJs & """${dirFlagVbs} --check-only"
rc = shell.Run(checkCmd, 0, True)
If rc <> 0 Then
  patchCmd = """" & nodeExe & """ """ & applyJs & """${dirFlagVbs} --if-needed --kill"
  shell.Run patchCmd, 7, True
End If

shell.Run """" & appExe & """" & baseArgs & extraArgs, 1, False
`;
writeVbsUtf16Le(launchVbs, launchContent);
console.log('✓ 已生成自动汉化启动脚本:', launchVbs);

// 3. 创建专用快捷方式并接管桌面/开始菜单/任务栏原有 Antigravity 快捷方式
try {
  createShortcut(
    desktopAutoLnk,
    wscriptExe,
    `"${launchVbs}"`,
    antigravityExe,
    __dirname,
    '启动 Antigravity（启动前自动检查并应用简体中文汉化）'
  );
  console.log('✓ 已创建桌面快捷方式:', desktopAutoLnk);
} catch (e) {
  console.warn('[提示] 未能写入桌面快捷方式:', e.message);
}

if (fs.existsSync(startMenuProgramsDir)) {
  try {
    createShortcut(
      startMenuAutoLnk,
      wscriptExe,
      `"${launchVbs}"`,
      antigravityExe,
      __dirname,
      '启动 Antigravity（启动前自动检查并应用简体中文汉化）'
    );
    console.log('✓ 已创建开始菜单快捷方式:', startMenuAutoLnk);
  } catch (e) {}
}

if (!noReplaceShortcut) {
  for (const item of managedShortcuts) {
    if (!fs.existsSync(item.lnk)) continue;
    try {
      createShortcut(
        item.lnk,
        wscriptExe,
        `"${launchVbs}"`,
        antigravityExe,
        __dirname,
        'Antigravity（自动汉化启动）'
      );
      console.log(`✓ 已接管${item.name}原 Antigravity 快捷方式`);
    } catch (e) {
      console.warn(`[提示] 未能接管${item.name}快捷方式:`, e.message);
    }
  }
}

console.log('\n[完成] 自动汉化已配置：');
console.log('  1. 每次开机登录会通过 Windows 任务计划静默核对 app.asar，若因更新变回英文则自动重新汉化；');
console.log('  2. 点击桌面/开始菜单/任务栏中的 Antigravity 图标启动时，都会先毫秒级核对汉化状态再打开客户端。');
