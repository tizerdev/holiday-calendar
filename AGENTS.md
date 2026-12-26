# AGENTS.md

节日万年历：以节日为主的中美万年历单页应用。翻看月历、农历与节气，查看节日倒计时、中国放假调休、美国联邦假日补休，并附带星座查询与配对。

## Project layout

这是一个**单文件静态站点**，仓库里只有一个源文件：

- `节日万年历.html` — 应用的唯一源文件，内含全部 HTML / CSS / JavaScript（约 200 行，压缩风格）
- `check.mjs` — Node 数据校验脚本，断言节假日、调休、复活节、按月节日与回归用例（唯一的自动化测试）
- `README.md` — 项目说明（功能、数据来源、使用与开发）
- `.github/workflows/pages.yml` — 推送到 `main` 先跑 `node check.mjs`，通过后自动发布到 GitHub Pages（发布前把 HTML 复制为 `index.html`）
- `AGENTS.md` — 本文件，AI 代理的项目定义

没有 `package.json`、没有构建步骤、没有外部测试框架。

## Setup commands

- 本地预览：直接用浏览器打开 `节日万年历.html`（`file://` 可正常运行）
- 或起一个静态服务器：`python3 -m http.server 8000`，然后访问 `http://localhost:8000/节日万年历.html`
- 安装依赖：无（第三方库全部走 CDN，见下）
- 构建：无（源文件即产物）
- 测试：`node check.mjs`（需联网取 lunar-javascript；离线可用 `LUNAR_JS=./lunar.js node check.mjs`）

## Runtime dependencies (CDN, 不要本地化)

- `lunar-javascript@1.6.12` — https://cdn.jsdelivr.net/npm/lunar-javascript@1.6.12/lunar.js（农历/节气换算，核心依赖）
- `Noto Serif SC` — Google Fonts（仅标题字形，缺失不影响功能）

离线环境（或 CDN 被拦截）下 `lunar-javascript` 异步加载失败或超时时，页面不阻塞首屏，降级为「仅公历 + 节日」并在顶部显示警告条（`#lwarn`），农历、节气、除夕不会出现。`lun()` 返回 `null` 而非抛错，所有取农历的地方都要判空；加载成功后清空 `lunC` / `infoC` 缓存并重绘。

## Code style

- **单文件、压缩式书写**：整个应用写在一个 `.html` 里，CSS 与 JS 都尽量压成单行，声明之间用 `;` 挤在一行；不要新增文件或拆目录，除非明确要求。
- 命名：短小单字母或拼音缩写（`$` 取元素、`D()` 造 UTC 日期、`add()` 加天、`key()` 取 `YYYY-MM-DD`）。沿用这种风格，别改成 `document.getElementById` 全称或长英文名。
- 日期一律用 **UTC** 构造与比较（`D(y,m,d)` → `Date.UTC`），避免本地时区偏移；只有"今天"用本地时间（`new Date()`）再转 UTC。
- **农历缓存**：`lun()` 与 `info()` 都按 `key()` 结果缓存（`lunC` / `infoC`，各上限 4000 条，超出按插入顺序淘汰）。缓存的是**未过滤**的事件列表，`show` 过滤在读取时才做——所以切换筛选不会读到脏缓存，翻月也不再重复换算农历。
- 主题/配色走 CSS 变量（`:root` 与 `:root[data-theme=light]`），新增颜色必须同时给深浅两套。
- **动效约定**：hover 反馈写在 `@media(hover:hover)` 内（避免触屏残留），按下反馈用 `:active`，持续动画（如今天标记呼吸）必须在 `@media(prefers-reduced-motion:reduce)` 里被兜底关掉。
- **星图背景**：星座页的星点画布只在星座页可见时跑 rAF（切回日历页即 `cancelAnimationFrame`），「减弱动态效果」时只画静态一帧；画布绝对定位 + `pointer-events:none`，不挡内容点击。
- 主题切换用 View Transitions API 做圆形扩散（`html.tw::view-transition-new(root)` + `--tx/--ty/--r`）；不支持该 API 或用户开启「减弱动态效果」时直接切换，别删掉降级分支。
- UI 文案全部中文；`lang="zh-CN"`。
- 偏好项存在 `localStorage`（键：`theme`、`show`），读写都要包 `try/catch`（隐私模式会抛错）。`show` 的结构升级见「偏好迁移」。
- DOM 更新一律用 `innerHTML` 拼接模板字符串，注意对插值做转义。
- 唯一的图片是 hero 背景（内联 base64 **WebP**，860px，约 17KB）——换图时先压到 20KB 以内再嵌入，别把原图直接贴进来；`check.mjs` 有体积断言守护。

## Domain data

- **中国节日**：公历固定表 `solarCN`、农历固定表 `lunarCN`（键为 `月-日`）。
- **节日事件表**：`fed(y)` 生成联邦假日；`yearEv(y)`（原 `usYear`）汇总两类事件并**逐条带分类**：联邦假日及其周末**补休**为 `us`；情人节、复活节（`easter()` 计算复活节日期）、母亲节、父亲节、万圣节、黑色星期五、平安夜等**民间节日为 `folk`**——它们不属于美国节日，单独开关。
- **中国调休**：`off` / `work` 两张表手工维护，格式为 `[起始日期, 连续放假天数, 补班日期列表]`，**当前只收录 2026 与 2027 年**——新年份前必须补数据，否则调休显示为空。
- **数据来源**：页脚的来源说明由 `offSrc`（年份 → 国办文号与链接）渲染；「目前收录 X 和 Y 年」由 `offYears` 从 `off` 表动态推导，不再写死。新增年份时 `off`、`offSrc`、`check.mjs` 三处必须同步。
- 节日分类：`cn`（中国）、`us`（美国联邦）、`folk`（民间）、`jq`（节气），四个复选框可分别开关。
- **本月列表**：左侧列表的「本月」页同时展示当月节日与 2 个节气（标签写作「本月节日 · 节气」），节气用 `jq` 配色区分。
- **偏好迁移**：`show` 由 `showAll={cn,us,jq,folk}` 初始化，从 `localStorage` 读回时**只接受已知键且必须是布尔值**，缺失的分类保持默认开启——所以旧版本存下的 `{cn,us,jq}` 会让新分类 `folk` 默认开启（母亲节等重新可见），脏值则整体回落到全开。

## Testing instructions

改数据或算法后先跑校验脚本：

- `node check.mjs` — 断言①调休表逐条对照国办通知；②复活节（1818-2038 已知日期 + 独立算法交叉验证）；③中美节假日与周末补休规则（含跨年补休）；④按月节日分布与 24 节气；⑤来源说明与覆盖年份；⑥内联图片体积；⑦节日分类归属与偏好迁移；⑧缓存命中率与渲染耗时（重复渲染 < 30ms）。失败会打印期望/实际并以退出码 1 结束
- 脚本不复制业务逻辑：它抽取 `节日万年历.html` 里的真实 JS 在 Node 中运行，改坏应用必然被测出
- **新增调休年份（如 2028）时，必须同步更新 `check.mjs` 里的 `OFFICIAL` 与 `MONTH_FEST`**，并给 `offSrc` 补上该年的文号与链接（否则页面显示「来源待补充」，脚本的链接数断言也会失败）

人工验证（浏览器打开 `节日万年历.html`）至少覆盖：

- 在浏览器打开页面，确认无 console 报错、农历/节气正常显示（说明 `lunar-javascript` 加载成功）
- 月份切换 ‹ › 与「回到今天」、年/月下拉选择都正常
- 「休」「班」标记出现在正确的日期上（`off` / `work` 数据核对）
- 美国假日在周六/周日时正确显示补休日
- 三个节日筛选复选框切换后，月历与列表同步更新
- 深色 / 浅色主题切换与全屏按钮正常
- 「✨ 星座」页：概览、查询（生日选择）、配对（契合度）三个标签页正常
- 拦截 CDN 脚本后刷新：不白屏，日历、公历节日、调休「休/班」标记、倒计时均正常，警告条可见，console 无报错

## PR & commit conventions

- 分支从 `main` 切出，不要直接推 `main`（仓库目前无远端，先在本地建分支）
- Commit message 用 conventional commits：`feat:` / `fix:` / `docs:` / `refactor:` / `chore:`
- 改动范围保持最小：单文件应用，一次提交只改一件事

## Security

- 不要提交密钥或个人信息；本项目无需任何密钥。
- 页面无后端、无用户数据存储，除 `localStorage` 的主题与筛选偏好外不落盘。
- 不要引入第三方脚本时不做来源校验——新增 `<script src>` 只允许来自 CDN 上的锁定版本。
