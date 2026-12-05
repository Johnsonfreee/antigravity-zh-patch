#!/usr/bin/env node
/**
 * 验证已安装 Antigravity 中的 app.asar 汉化补丁完整性与语法正确性
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import vm from 'vm';
import { createRequire } from 'module';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { resolveAntigravityPaths, resolveAsarPrefix } from './locate-antigravity.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { installDir, asarPath } = resolveAntigravityPaths(process.argv.slice(2));
const ASAR_CMD = resolveAsarPrefix(__dirname);

console.log('=== Antigravity 汉化补丁校验 ===');
console.log('安装目录:', installDir);
console.log('目标文件:', asarPath);

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-verify-'));
try {
  execSync(`${ASAR_CMD} extract "${asarPath}" "${tempDir}"`, { stdio: 'pipe' });

  const utilsContent = fs.readFileSync(path.join(tempDir, 'dist', 'utils.js'), 'utf8');
  const preloadContent = fs.readFileSync(path.join(tempDir, 'dist', 'preload.js'), 'utf8');
  const ipcContent = fs.readFileSync(path.join(tempDir, 'dist', 'ipcHandlers.js'), 'utf8');
  const i18nPath = path.join(tempDir, 'dist', 'i18nZh.js');
  if (!fs.existsSync(i18nPath)) {
    throw new Error('dist/i18nZh.js 不存在，汉化补丁未注入！');
  }
  execSync(`node --check "${i18nPath}"`);
  const i18nContent = fs.readFileSync(i18nPath, 'utf8');

  const utilsMatches = utilsContent.match(/const __runZhOverlay/g) || [];
  const preloadMatches = preloadContent.match(/\[antigravity-zh-preload-start\]/g) || [];
  const hasContextMenu = ipcContent.includes('localizeContextMenuLabel');
  console.log(`- utils.js __runZhOverlay 声明次数: ${utilsMatches.length}`);
  console.log(`- preload.js 注入块次数: ${preloadMatches.length}`);
  console.log(`- ipcHandlers.js 原生右键菜单汉化: ${hasContextMenu ? '已注入' : '未注入'}`);
  if (utilsMatches.length > 1 || preloadMatches.length !== 1 || !hasContextMenu) {
    throw new Error('检测到重复注入或缺少关键注入块！');
  }

  // 验证 Node 主进程 require('./i18nZh') 导出正常
  const nodeMod = require(i18nPath);
  if (!nodeMod || typeof nodeMod.translatePhrase !== 'function') {
    throw new Error('dist/i18nZh.js 在 Node 主进程下未正确导出 translatePhrase！');
  }
  if (nodeMod.translatePhrase('Permission preset') !== '权限预设') {
    throw new Error('Node 主进程 translatePhrase 校验失败！');
  }

  const samples = [
    ['Permission preset', '权限预设'],
    ['This computer', '本地计算机'],
    ['Tool permissions', '工具权限'],
    ['Network access rules', '网络访问规则'],
    ['Enable notifications for agent', '启用智能体通知'],
    ['Open links in', '链接打开方式'],
    ['Your plan: Google AI Pro', '当前方案：Google AI Pro'],
    ['Conversation steps', '对话步骤'],
    ['Notification settings', '通知设置'],
    ['Color theme', '颜色主题'],
    ['Weekly limit', '每周额度'],
    ['Weekly Limit', '每周限额'],
    ['Group By', '分组方式'],
    ['Sort Conversations', '对话排序'],
    ['Last Updated', '最近更新'],
    ['Sort Projects', '项目排序'],
    ['Custom Order', '自定义顺序'],
    ['Display', '显示'],
    ['Auto Pin', '自动置顶'],
    ['Archived Only', '仅看已归档'],
    ['Not in Project', '未归属项目'],
    ['Submit feedback', '提交反馈'],
    ['Local Checkout', '本地检出'],
    ['Work locally on Doc Viewer/, antigravity-zh-patch/', '在本地直接操作 Doc Viewer/, antigravity-zh-patch/'],
    ['Worktree from Doc Viewer/, antigravity-zh-patch/', '基于 Doc Viewer/, antigravity-zh-patch/ 创建工作树'],
    ['Previous Worktrees', '历史工作树'],
    ['Configure Branches', '配置分支'],
    ['Queue message', '排队消息'],
    ['Send Now', '立即发送'],
    ['Enter Queues after the turn', 'Enter：当前轮次结束后发送'],
    ['Alt+Enter Sends immediately', 'Alt+Enter：立即发送'],
    ['Alt+Enter On empty prompt, sends next in queue', 'Alt+Enter：输入框为空时发送队列中的下一条'],
    [
      'You have hit your 5-hour limit, so the weekly limit does not currently apply. Your 5-hour limit will refresh in 4 hours, 17 minutes.',
      '您已达到 5 小时额度上限，因此当前不适用每周额度限制。您的 5 小时额度将在 4 小时 17 分钟后刷新。'
    ],
    [
      'You have hit your 5-hour limit, it will refresh in 4 hours, 17 minutes. If on a supported paid plan, you can use AI credits in the interim.',
      '您已达到 5 小时额度上限，将在 4 小时 17 分钟后刷新。如果您处于受支持的付费方案中，期间可使用 AI 额度。'
    ],
    ['Preset', '预设'],
    ['Default Dark', '默认深色'],
    ['Background', '背景色'],
    ['Foreground', '前景色'],
    ['Code Preview', '代码预览'],
    ['Layout Controls', '布局控制'],
    ['Terminal: Select All', '终端：全选'],
    ['Configure global network secrets and environment variables for your cloud environments.', '为您的云端环境配置全局网络密钥和环境变量。'],
    ['Network secrets', '网络密钥'],
    ['+ Add secret', '+ 添加密钥'],
    ['Never exposed inside your environment. Injected by the proxy only on requests to allowed hosts.', '不会在您的环境内部暴露，仅在向允许的主机发起请求时由代理自动注入。'],
    ['No global network secrets saved yet.', '暂未保存全局网络密钥。'],
    ['Environment variables', '环境变量'],
    ['+ Add variable', '+ 添加变量'],
    ['Available directly inside your environment. Code running in the environment can read these values.', '在您的环境内部直接可用，环境中运行的代码可以读取这些值。'],
    ['No global environment variables saved yet.', '暂未保存全局环境变量。'],
    ['Seasonal touches', '节日点缀'],
    ['Small holiday details through Jan 1', '在 1 月 1 日前展示小巧的节日界面细节'],
    ['Configure what the agent can do in local and cloud conversations.', '配置智能体在本地和云端对话中可执行的操作。'],
    ['Cloud', '云端'],
    ['Controls permissions for cloud conversations.', '控制云端对话的权限。'],
    ['Default and Auto need the terminal sandbox, which isn\'t available on this host.', '“默认”和“自动”模式需要终端沙箱，但当前主机不支持该功能。'],
    ['This undo action will not make any code changes.', '此撤消操作不会对代码进行任何更改。'],
    ['Revert file changes', '还原文件更改'],
    ['You can upgrade to a Google AI Ultra plan to receive higher rate limits.', '您可以升级到 Google AI Ultra 方案以获得更高的速率限制。'],
    ['Upgrade to AI Ultra', '升级至 AI Ultra'],
    ['Gemini API Key', 'Gemini API 密钥'],
    ['Enter API key', '输入 API 密钥'],
    ['Permissions cannot be changed while the agent is running', '智能体运行期间无法更改权限'],
    ['Add Context', '添加上下文'],
    ['Select Model', '选择模型'],
    ['Send Message Enter', '发送消息 Enter'],
    ['Queue Message Enter', '排队发送消息 Enter'],
    ['Queue Message (Alt+Enter)', '排队发送消息 (Alt+Enter)'],
    ['Pin Entire Project', '置顶整个项目'],
    ['Create New Project', '创建新项目'],
    ['Plugin permissions', '插件权限'],
    ['Changes plugins can make without asking.', '插件无需征询确认即可进行的更改。'],
    ['Conversation Archived', '对话已归档'],
    ['Conversation Unarchived', '对话已取消归档'],
    ['From settings', '来自设置'],
    ['Your This Computer setting', '您的本地计算机设置'],
    ['Use Global Settings', '使用全局设置'],
    ['Configure allowed and denied paths for file reads and writes.', '配置允许和拒绝读取及写入的文件路径。'],
    ['When toggled on, Antigravity collects usage data to help Google enhance performance and features.', '开启后，Antigravity 将收集使用数据以帮助 Google 改进性能与功能。'],
    ['Receive product updates, tips, and promotions from Google Antigravity via email.', '通过电子邮件接收来自 Google Antigravity 的产品更新、使用技巧和促销信息。'],
    ['Hide name and email', '隐藏姓名和邮箱'],
    ['Hide your name, email, and profile photo from the greeting, settings, and feedback screens.', '在欢迎界面、设置和反馈页面中隐藏您的姓名、邮箱和头像。'],
    ['By using this app, you agree to its', '使用本应用即表示您同意'],
    ['Side Question', '辅助提问'],
    ['2 Side Questions', '2 条辅助提问'],
    ['Downloads', '下载'],
    ['Inspect element to comment', '检查元素以添加评论'],
    ['Add screenshot to conversation', '将屏幕截图添加到对话'],
    ['Open in external browser', '在外部浏览器中打开'],
    ['go to', 'go to']
  ];

  const textNodes = samples.map(([text]) => ({
    nodeType: 3,
    nodeValue: text,
    parentElement: { nodeType: 1, tagName: 'DIV', closest: () => null }
  }));

  // 额外模拟 <input placeholder="Enter API key"> 与 API Keys / 归档提示 / 发送快捷键复合节点
  const apiKeyInput = {
    nodeType: 1,
    tagName: 'INPUT',
    _attrs: { placeholder: 'Enter API key', 'aria-label': 'Gemini API key' },
    dataset: {},
    childNodes: [],
    children: [],
    closest: () => null,
    getAttribute(name) { return this._attrs[name] ?? null; },
    setAttribute(name, val) { this._attrs[name] = val; }
  };
  const apiAddNode = { nodeType: 3, nodeValue: 'Add ' };
  const apiLinkTextNode = { nodeType: 3, nodeValue: 'your Google AI Studio key' };
  const apiTailNode = { nodeType: 3, nodeValue: ' to use Gemini models at API pricing for chats on this computer.' };
  const apiLinkEl = {
    nodeType: 1,
    tagName: 'A',
    firstChild: apiLinkTextNode,
    textContent: 'your Google AI Studio key'
  };
  const apiLinkWrap = { nodeType: 1, tagName: 'SPAN', childNodes: [apiLinkEl], children: [apiLinkEl] };
  const apiSubtitleEl = {
    nodeType: 1,
    tagName: 'DIV',
    dataset: {},
    childNodes: [apiAddNode, apiLinkWrap, apiTailNode],
    children: [apiLinkWrap],
    closest: () => null,
    getAttribute: () => null,
    querySelector: (sel) => sel === 'a[href="https://aistudio.google.com/apikey"]' ? apiLinkEl : null
  };
  apiAddNode.parentElement = apiSubtitleEl;
  apiTailNode.parentElement = apiSubtitleEl;

  const archPrefixNode = { nodeType: 3, nodeValue: 'View archived in the sidebar (' };
  const archIconEl = { nodeType: 1, tagName: 'IMG', childNodes: [], children: [], getAttribute: () => null, closest: () => null };
  const archTailNode = { nodeType: 3, nodeValue: ' Customize Sidebar).' };
  const archToastEl = {
    nodeType: 1,
    tagName: 'P',
    dataset: {},
    childNodes: [archPrefixNode, archIconEl, archTailNode],
    children: [archIconEl],
    closest: () => null,
    getAttribute: () => null,
    querySelector: () => null
  };
  archPrefixNode.parentElement = archToastEl;
  archTailNode.parentElement = archToastEl;

  const sendSplitEl = {
    nodeType: 1,
    tagName: 'DIV',
    dataset: {},
    childNodes: [{ nodeType: 3, nodeValue: 'Send Message' }, { nodeType: 3, nodeValue: ' ' }, { nodeType: 3, nodeValue: 'Ctrl+Enter' }],
    children: [],
    textContent: 'Send Message Ctrl+Enter',
    closest: () => null,
    getAttribute: () => null,
    querySelector: () => null
  };

  const bodyEl = {
    nodeType: 1,
    tagName: 'BODY',
    attributes: [],
    getAttribute: () => null,
    childNodes: [...textNodes, apiKeyInput, apiSubtitleEl, archToastEl, sendSplitEl],
    children: [apiKeyInput, apiSubtitleEl, archToastEl, sendSplitEl],
    closest: () => null
  };
  const sandbox = {
    window: {},
    document: {
      readyState: 'complete',
      documentElement: bodyEl,
      body: bodyEl,
      createTreeWalker: () => ({ nextNode: () => null }),
      addEventListener: () => {}
    },
    Element: { prototype: { attachShadow: () => ({}) } },
    NodeFilter: { SHOW_TEXT: 4 },
    MutationObserver: class { observe() {} },
    WeakMap,
    WeakSet,
    setTimeout: () => {}
  };
  sandbox.window = sandbox;
  vm.runInNewContext(i18nContent, sandbox);

  for (let i = 0; i < samples.length; i++) {
    const [src, expected] = samples[i];
    const actual = textNodes[i].nodeValue;
    if (actual !== expected) {
      throw new Error(`翻译校验失败: "${src}" => "${actual}" (期望 "${expected}")`);
    }
  }
  if (apiKeyInput._attrs.placeholder !== '输入 API 密钥' || apiKeyInput._attrs['aria-label'] !== 'Gemini API 密钥') {
    throw new Error(`属性翻译校验失败: placeholder=${apiKeyInput._attrs.placeholder}, aria-label=${apiKeyInput._attrs['aria-label']}`);
  }
  const combinedApiSub = apiAddNode.nodeValue + apiLinkTextNode.nodeValue + apiTailNode.nodeValue;
  const expectedApiSub = '添加您的 Google AI Studio 密钥，即可在此计算机的对话中按 API 定价使用 Gemini 模型。';
  if (combinedApiSub !== expectedApiSub) {
    throw new Error(`API Keys 复合说明校验失败: "${combinedApiSub}" !== "${expectedApiSub}"`);
  }
  const combinedArch = archPrefixNode.nodeValue + archTailNode.nodeValue;
  if (combinedArch !== '可在侧边栏中查看已归档对话（ 自定义侧边栏）。') {
    throw new Error(`归档提示复合节点校验失败: "${combinedArch}"`);
  }
  if (sendSplitEl.textContent !== '发送消息 Ctrl+Enter') {
    throw new Error(`发送快捷键拆分节点校验失败: "${sendSplitEl.textContent}"`);
  }
  console.log(`✓ 校验通过：语法、Node 主进程导出、注入幂等性、复合节点与 ${samples.length} 项核心翻译测试全部 PASS`);
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}
