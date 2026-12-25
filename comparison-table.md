# 测试框架对比表

数据来源：[Vitest 中文文档「测试框架比较」](https://cn.vitest.dev/guide/comparisons)、[Node.js test runner 文档](https://nodejs.org/api/test.html)

## 一、各框架定位与核心差异（基于 Vitest 官方比较页）

| 框架                | 运行环境                                      | 对 Vitest 的定位                                      | 核心差异                                                                                                                                                                            |
| ------------------- | --------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vitest**          | Node.js，可选 jsdom/happy-dom，支持浏览器模式 | 参考基准（自身）                                      | 基于 Vite，与 Vite 共享配置（`vite.config.js`、插件）；内置 TS、JSX、快照、覆盖率、mock；智能监听（仅重跑受影响测试）；兼容 Jest API                                                |
| **Jest**            | Node.js                                       | Vite 项目下可用（vite-jest），但会形成第二套构建管线  | 出自箱即用的 `it`/`expect`、快照、mock、覆盖率；与 Vitest API 高度兼容，可作为替换；非 Vite 项目仍是选项                                                                            |
| **Mocha**           | Node.js + 浏览器                              | 可靠选择，但功能需额外配置                            | 默认不带断言库（常搭 Chai）；默认串行执行（`--parallel` 受报告器限制）；需额外配置 TS、JSX、快照、覆盖率、mock、智能监听                                                            |
| **uvu**             | Node.js + 浏览器                              | 简单脚本快速选项，但功能有限                          | 单线程运行（测试未隔离，可能泄漏）；使用 require/loader 钩子转译，不复用 Vite 插件系统；无智能监听模式                                                                              |
| **Cypress**         | 真实浏览器                                    | 互补工具：Vitest 负责头部逻辑，Cypress 负责浏览器逻辑 | 基于浏览器的 E2E/组件测试，可捕获 Vitest 无法捕获的问题（真实浏览器 API、布局引擎）；以 IDE 为中心，非非浏览器单元测试好选                                                          |
| **WebdriverIO**     | 真实浏览器（含移动端）                        | 互补工具                                              | 基于 Web 标准（WebDriver）自动化；底层使用 Vitest 组件做组件测试 mock/stub；可在更多环境测试                                                                                        |
| **Web Test Runner** | 无头浏览器                                    | 互补工具                                              | 在真实浏览器执行环境运行，无需模拟 DOM；不自带断言/模拟库，需自行添加                                                                                                               |
| **Playwright**      | Chromium / Firefox / WebKit                   | 互补工具：Vitest 做单元/组件，Playwright 做 E2E       | 跨浏览器 E2E 控制真实浏览器；Vitest 浏览器模式在浏览器原生运行测试（与 Vitest runner 一致），但仍有限制                                                                             |
| **node:test**       | Node.js 进程                                  | 与 Vitest API 相近的内置选项                          | Node.js 内置（无额外依赖），`test`/`test.describe` 风格与 Vitest 相近；内置 type stripping（无 tsconfig 路径别名、不支持 `.tsx`）；默认进程隔离，支持 `--watch`、快照、mock、覆盖率 |

## 二、Vitest vs node:test 功能详细对比

| 特性                   | Vitest                                                                                           | node:test（Node.js 内置）                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| **安装依赖**           | `npm install -D vitest`（基于 Vite）                                                             | 无需安装，Node.js ≥ 18 已内置（`node --test`）                                                                                         |
| **默认运行环境**       | Node.js；可选 jsdom / happy-dom；浏览器模式                                                      | Node.js 进程（无浏览器 DOM，如需 jsdom 需手动加载）                                                                                    |
| **TypeScript**         | 内置支持（Vite 转译）                                                                            | 内置 type stripping（默认开启，`.ts` 文件，`.tsx` 不支持；不读 `tsconfig.json`，无路径别名；完整特性需第三方如 tsx）                   |
| **JSX / React**        | 内置支持                                                                                         | 不支持（原生 Node.js 无 JSX 转换）                                                                                                     |
| **断言 API**           | `expect`（Jest 兼容，丰富 matchers）                                                             | `t.assert` / `node:assert`（严格模式断言，如 `assert.deepStrictEqual`）                                                                |
| **快照测试**           | 内置快照                                                                                         | 内置：`t.assert.snapshot(value)`、`t.assert.fileSnapshot(value, path)`                                                                 |
| **模拟对象 (mock)**    | `vi.fn()` / `vi.spyOn()` / `vi.mock()`（模块级 mock）/ `vi.useFakeTimers()` / `vi.useFakeDate()` | `test.mock.fn()` / `.method()` / `.getter()` / `.setter()` / `.property()` / `.module()`；`test.timers.enable()` 模拟计时器；日期 mock |
| **覆盖率**             | 内置（v8 / istanbul providers，`vitest --coverage`）                                             | 内置：`node --test --experimental-test-coverage`；`lcov` reporter 生成详细报告，`tap`/`spec` 打印摘要；支持行/分支/函数阈值            |
| **监听 / 观察模式**    | 智能监听（Vite HMR，仅重新运行受影响的测试）                                                     | `--watch`，监听测试文件及其依赖变化并重跑受影响测试                                                                                    |
| **并行执行与隔离**     | Worker Threads 隔离，并行运行                                                                    | 默认 `--test-isolation=process`（每个测试文件独立子进程），支持并行；每个文件分配 `workerId`                                           |
| **钩子**               | `beforeAll/afterAll/beforeEach/afterEach`                                                        | `test.beforeAll/afterAll`、`test.beforeEach/afterEach`（含 TestContext/SuiteContext）                                                  |
| **跳过 / TODO / only** | `test.skip` / `test.todo` / `test.only`                                                          | `t.skip()` / `t.todo()` / `{ only: true }`（配合 `--test-only`）                                                                       |
| **子测试**             | `describe().it()`、`test.each()` 等                                                              | `t.test(name, fn)`（子测试），可嵌套；支持 `concurrency`                                                                               |
| **测试标签过滤**       | `test.tags` / 描述筛选                                                                           | `context.tags`，配合 `--test-name-pattern` / `--test-filter` 等 CLI 标志                                                               |
| **随机执行**           | 支持                                                                                             | `--test-randomize` / `--test-random-seed`（不与 `--watch` 同时使用）                                                                   |
| **失败重跑**           | 可配置                                                                                           | `--test-rerun-failures`（`t.attempt` 记录第几次尝试）                                                                                  |
| **测试报告 / UI**      | 多报告器 + 内置 UI 模式（可视化测试管理）                                                        | 内置 reporter：`spec`（默认）、`tap`、`dot`、`junit`、`lcov`（覆盖率）；支持自定义 reporter；无 GUI                                    |
| **基准测试**           | `vitest --bench`（Benchmark）                                                                    | 无（Node 有独立的实验性 Benchmark runner `node:bench`）                                                                                |
| **配置复杂度**         | 低（与 Vite 共享配置与插件）                                                                     | 极低（Node.js 内置，无额外配置，CLI 标志驱动）                                                                                         |
| **适用场景**           | Vite 驱动的 Web 项目单元/组件测试                                                                | 纯 Node.js 项目；需要零依赖、无配置的内置测试运行器                                                                                    |

## 三、快速决策

- **使用 Vite 做前端/全栈项目** → 首选 **Vitest**（共享 Vite 配置、TS/JSX、智能监听、丰富功能）。
- **纯 Node.js 项目，不想引入依赖** → 用 **node:test**（零依赖，CLI 即可跑测试，适合脚本和服务端逻辑）。
- **浏览器真实行为验证**（E2E、跨浏览器、DOM/layout） → **Playwright / Cypress / WebdriverIO** 与 Vitest 搭配，而不是互相替代。
- **从 Jest 迁移** → Vitest 是推荐方案（Jest 兼容 API，可直接替换）。
