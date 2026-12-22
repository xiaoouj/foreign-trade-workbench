# Foreign Trade Workbench · 外贸CRM

面向外贸团队的自托管 CRM。原生 JavaScript 前端、Node.js HTTP 后端，默认以 JSON 文件存储，可选 MySQL / MariaDB。界面以中文为主，贸易单证支持中英文。

## 本次更新 · 2026-12-22

- 客户档案新增编号，可通过编号查找客户并核对关联的业务单据。报价和订单按年份、流水号及子单号排序。
- 出货管理新增运费登记与跟踪。AI 管家支持查询报价、订单明细和客户编号。
- 工作台支持切换浅色、暗色和系统主题，可选择六种强调色。管理员和经理可设置团队共用标志。
- 询盘分析支持按月份、阶段和负责人筛选，业绩图可对照目标。客户、询盘、报价和订单页面合并重复请求。

## 2026-12-09

- **浏览器扩展**升级到外贸助手 3.1.1，在阿里国际站卖家网页版的基础上新增 WhatsApp Web，支持网页内嵌抽屉、会话同步、翻译和建议回复。
- **客户资料**新增当地时间、发邮件和建任务快捷操作、多联系人管理，以及按成交年份、金额、首次下单和半年复购筛选。国家字段统一显示中文，支持中英文搜索。
- **订单与 AI 录入**支持产品选取和自动关联、运费等附加费用、预付款与实收金额，以及可自定义的订单大类。常用 AI 识别入口集中在顶栏。
- **报表与性能**支持将询盘、产品、订单和业绩分析导出为 PDF。产品库先加载列表，随后补充历史汇率折算，文档解析在独立线程运行。

完整记录见 [更新日志](CHANGELOG.md)。

## 2026-11-30 更新

- **产品库**支持新建、删除产品大类和更换分类配图。删除大类后，关联产品移到「待归类」，档案和历史报价保留。新建产品时可使用本地 AI 补填空白字段。
- **产品分析**按产品库分类统计，点击大类可查看细类及单品占比，其余分析卡片随筛选更新。
- **订单分析**使用订单保存的分类，支持环形图、条形图和雷达图。复购分析增加报价转化率、首单后转化率，以及报价调整超过一次的成交订单明细。
- **订单录入**支持按编号查重。AI 识别遇到同编号时，可核对差异后更新原订单。
- **历史汇率**随订单保存。外币订单优先按下单日折算人民币，缺少汇率时可先保存订单，由后台补齐。产品参考价按价格日期折算。
- **客户与操作日志**增加本年订单数、分页日志和更清楚的变更摘要。

完整记录见 [更新日志](CHANGELOG.md)。

## 功能

- 客户与联系人、询盘商机、报价修改历史、订单及付款进度。
- 询盘草稿箱、个人 MCP 接入、原文核对、去重、补充字段和关联已有询盘。
- 报价可自动关联询盘；版本合并保护修改历史和人工维护的询盘状态。
- 产品档案、技术参数、资料附件、自定义大类与报价选品。
- 产品与订单分析各有独立视图，覆盖产品细类、复购和报价转化。
- 订单保存历史汇率和人民币折算金额，产品参考价显示历史折算。
- 历史报价支持 CSV / JSON 本地导入、预览、去重和整理；导入记录保存在部署数据目录。
- 任务看板与日历、提醒、业绩报表、客户当地时间与汇率。
- 报价与订单支持筛选汇总、列表与卡片、详情抽屉及分阶段收款。
- 可选 OpenAI 兼容 AI 接口：文档识别、沟通摘要及业务辅助。
- PDF / Word / Excel / TXT / CSV 录入，报价明细与原文总额核对。
- 管理员与业务员权限、审计记录、可选邮箱与 WhatsApp 接入。

## 界面预览

截图中的客户、联系人、询盘、订单、报价及产品价格均为合成演示数据，不含真实业务记录。

| 工作台 | 客户资料 |
|:--:|:--:|
| ![工作台截图（合成数据）](docs/screenshots/dashboard-synthetic.jpg) | ![客户资料截图（合成数据）](docs/screenshots/customers-synthetic.jpg) |

| 商机看板 | 订单数据 |
|:--:|:--:|
| ![商机看板截图（合成数据）](docs/screenshots/opportunities-synthetic.jpg) | ![订单数据截图（合成数据）](docs/screenshots/orders-synthetic.jpg) |

| 报价管理 | 产品库 |
|:--:|:--:|
| ![报价管理截图（合成数据）](docs/screenshots/quotations-synthetic.jpg) | ![产品库截图（合成数据）](docs/screenshots/product-catalog-synthetic.jpg) |

| 产品分析 | 订单分析 |
|:--:|:--:|
| ![产品分析截图（合成数据）](docs/screenshots/product-analysis-synthetic.jpg) | ![订单分析截图（合成数据）](docs/screenshots/order-analysis-synthetic.jpg) |

| 任务看板 | 操作日志 |
|:--:|:--:|
| ![任务看板截图（合成数据）](docs/screenshots/tasks-synthetic.jpg) | ![操作日志截图（合成数据）](docs/screenshots/audit-synthetic.jpg) |

公开版不包含真实客户数据、公司银行账户、原部署配置或任何预设 API 密钥。首次启动为空业务库。3D 装箱求解模块不在本 MIT 发行版内；体积/载重计算及装箱单单证仍保留。


## 本地运行

需要 Node.js **22.16 或更新的 22.x/24.x 版本**。

```sh
npm ci
cp .env.example .env
# 编辑 .env，为 FTW_ADMIN_PASSWORD 设置自己的随机密码（至少 10 位）
npm start
```

浏览器访问 <http://localhost:4173>。初始用户名为 `admin`，密码为自己设置的 `FTW_ADMIN_PASSWORD`；该变量仅用于首次建库，不会重置已有用户。

业务数据、登录签名密钥、上传文件和 AI 配置保存在 `data/`。此目录与 `.env` 已加入忽略规则，请独立备份，勿提交到代码仓库。历史报价 CSV / JSON 和任何来源文件也可能包含客户与价格资料，请勿提交。首次使用单证前，请填写自己的公司资料和收款账户；此版本没有内置卖方资料。

## Docker

```sh
cp .env.example .env
# 先填写 FTW_ADMIN_PASSWORD
docker compose up -d --build
```

默认仅绑定本机 `127.0.0.1:4173`，数据写入命名卷 `workbench-data`。需要局域网访问时明确设置 `FTW_BIND_ADDRESS`；公开网络部署应置于 HTTPS 反向代理和访问控制之后。升级使用 `docker compose up -d --build`；备份前核对命名卷，不要用 `down -v` 清除业务数据。

## 外贸助手浏览器扩展

外贸助手 3.1.1 支持阿里国际站卖家网页版和 WhatsApp Web。可以读取当前客户会话、匹配 CRM 客户并在核对后同步。WhatsApp Web 独立应用窗口也可以使用网页内嵌抽屉，并支持双语翻译和 AI 建议回复。

[安装与配置说明](extensions/alibaba-cs-helper/README.md) · [下载外贸助手 3.1.1](docs/downloads/foreign-trade-helper-3.1.1.zip)

## AI 与外部服务

CRM 基础功能不需要 AI 密钥。在“AI 助手设置”中配置自己的 OpenAI 兼容地址、模型与密钥。使用 AI 时，提交的文档文字或业务上下文会发送到所配置的服务；也可使用自托管服务。

扫描图片 PDF 没有文本层时不能直接识别；请先 OCR。复杂 PDF 表格仍须核对产品名称、数量、单价、零价行和币种。金额提示仅辅助核对，不替代人工确认。汇率功能请求第三方汇率服务，不发送业务记录。

## 可选 MySQL / MariaDB

原生运行时设置 `FTW_STORAGE=mysql` 以及 `.env.example` 中的 `FTW_DB_*` 参数。请自行提供数据库和权限适当的数据库账号。数据库连接不可用时当前实现会回退到 JSON 模式，部署时应检查启动日志，避免误认为数据已写入数据库。默认 Docker 配置刻意只提供独立 JSON 部署。

可选的历史报价本地来源可放在 `import-source/quote-knowledge.json`，或设置 `FTW_IMPORT_SOURCE_DIR` 指向自己的目录；该目录已被 Git 和 Docker 构建忽略。公开版不含知识库来源链接或历史客户记录。也可直接使用界面上传 CSV / JSON。

`db/migrate.js` 是运维工具，运行前备份并阅读脚本；不要对唯一生产数据直接尝试迁移。

## 测试

```sh
npm test
```

自动化测试启动隔离的数据目录。浏览器测试需要自行安装 Playwright 和 Chromium；例如：

```sh
npm install --no-save playwright
npx playwright install chromium
node tests/quotation-mapping.browser.cjs
```

可用 `FTW_PLAYWRIGHT_MODULE` / `FTW_CHROME` 指定现有安装。没有把任何真实报价文件或联系人打包为测试样本。

## 项目结构

- `server.js`：HTTP API、认证、权限与文件服务。
- `public/`：界面与浏览器业务逻辑。
- `db/`：JSON / MySQL 数据层与迁移工具。
- `doc-parser.js`：文件文字提取与 PDF 行整理。
- `sales-records.js`：销售字段与报价版本规则。
- `connectors/`：可选消息接入服务，需要独立配置。
- `tests/`：接口、业务规则及浏览器回归测试。

## 许可证与贡献

原创代码采用 [MIT](LICENSE)。依赖使用其各自许可证，见 [第三方说明](THIRD_PARTY_NOTICES.md)。本项目是可自托管的初始公开版本，尚未经过独立安全审计。问题反馈请使用合成数据，不要在 issue、日志或截图中提交真实客户资料、访问令牌或密码。

参见 [脱敏范围](SANITIZATION.md)、[贡献指南](CONTRIBUTING.md) 和 [安全报告](SECURITY.md)。
