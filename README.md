# 禅导航 (ZenNavigator)

化繁为简，专注所需 —— 为 Halo 2.21+ 打造的 iTab 风格毛玻璃极简导航页与全功能桌面工作台插件，内置 `/nav` 前台路由与全新 Halo Console 后台管理界面。

![作者](https://img.shields.io/badge/作者-Handsome-blue)
![版本](https://img.shields.io/badge/版本-2.1.0-green)
![Halo](https://img.shields.io/badge/Halo-%3E%3D2.21.7-4f6ef7)
![许可证](https://img.shields.io/badge/许可证-GPL--3.0-orange)

## 核心特性

- **iTab 风格毛玻璃分类导航**：桌面端提供可折叠/展开的 72px 左侧毛玻璃分类栏（支持鼠标滚轮与 `Alt+↑/↓` 切换、纯净模式自动收起），移动端自动切换为底部毛玻璃横向胶囊栏。
- **自定义分类与灵活整理**：支持新建/编辑/删除自定义分类（15 种图标可选）、隐藏与一键恢复默认分类、在当前分类直接添加应用/书签、右键任意站点「移动到分类」、文件夹收纳与拖拽排序。
- **21 款开箱即用桌面小组件**：内置万年历/农历黄历/法定节假日、备忘录、待办事项、纪念日倒数、番茄钟（含白噪音）、二维码生成、密码生成器、调色板/中国传统色、世界时钟与秒表、Markdown 随记、开发者工具箱、图片压缩、计算器、单位换算、金额大写、今天吃什么、扫雷、2048 等，全程离线可用。
- **高清壁纸与个性化外观**：内置高清壁纸库并支持登录用户自定义上传壁纸（后台下拉选择 Halo 存储策略并限制最大上传体积），支持亮度、模糊度调节与纯净模式。
- **登录用户自动云端同步**：每个登录用户拥有独立的个人书签、自定义分类、隐藏配置、图标排序、备忘录与壁纸设置，改动实时云端同步，换设备或重新登录后自动恢复；访客零门槛本地体验。
- **极简高效的 Console 后台管理**：分类与站点双栏卡片网格管理、支持 **JSON 批量导入/导出**（含自动建分类与去重）、一键导入内置 90+ 精选站点库、批量移动分类与用户书签管理。

## 界面预览

### 桌面主页（iTab 毛玻璃可折叠分类栏 + 高清壁纸 + 桌面小组件）
![桌面主页](https://raw.githubusercontent.com/acanyo/halo-plugin-zenNavigator/master/docs/screenshots/home.png)

### 分类视图（左侧栏切换分类 / 自定义分类 / 右键移动站点）
![分类视图](https://raw.githubusercontent.com/acanyo/halo-plugin-zenNavigator/master/docs/screenshots/category.png)

### 21 款开箱即用桌面小组件商店
![桌面小组件商店](https://raw.githubusercontent.com/acanyo/halo-plugin-zenNavigator/master/docs/screenshots/widgets.png)

### 万年历 / 农历黄历与节气小组件
![万年历与黄历](https://raw.githubusercontent.com/acanyo/halo-plugin-zenNavigator/master/docs/screenshots/calendar.png)

## 演示与交流

- 演示站：[https://lik.cc/nav](https://lik.cc/nav)
- 使用文档：[https://docs.lik.cc/](https://docs.lik.cc/)

![交流群](https://www.lik.cc/upload/iShot_2025-03-03_16.03.00.png)

## 使用方式

1. 安装与更新插件可参考 Halo 官方文档：<https://docs.halo.run/user-guide/plugins>。
2. 启用插件后，在 Console 左侧进入 **禅导航** 菜单管理默认分类、站点与 JSON 导入导出，或在插件设置中配置默认搜索引擎、壁纸存储策略及上传大小限制。
3. 前台直接访问 `/nav` 即可使用（内置完整开箱即用模板，无需主题适配）。

## 本地开发与构建

```bash
git clone https://github.com/acanyo/halo-plugin-zenNavigator.git
cd halo-plugin-zenNavigator

# 安装前端依赖并全量构建 + 运行单元测试（含 Java & UI）
./gradlew clean build
```

构建产物位于 `build/libs/plugin-ZenNavigator-2.1.0.jar`，可直接上传至 Halo 后台安装。

## 许可证

本项目采用 [GPL-3.0](LICENSE) 许可证开源。

## 联系方式

- 作者：Handsome
- 网站：[https://lik.cc](https://lik.cc)
