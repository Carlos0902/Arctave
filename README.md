# Arctave

Arctave 是一个在本机浏览器中运行的架构编辑器。用 `.arctave` 文本文件记录节点、变量和流程，在编辑器中查看和修改架构，也可以导出独立 HTML 或 JSON。

## 让 AI 安装到本地

将下面整段复制给能操作本机终端的 AI 助手。

```text
请在我的电脑上安装并启动 Arctave，仓库地址是 https://github.com/Carlos0902/Arctave 。
请先检查 Git、Node.js 和 npm。推荐使用 Node.js 24.x（至少 24.15.0）和 npm 10.2.3 或更高版本。
在我的项目目录中执行 git clone https://github.com/Carlos0902/Arctave.git。如果已经有这个仓库，请复用现有副本并保留我的修改。如果仓库需要登录，请使用我本机已授权的 GitHub 账号。
进入仓库后执行 npm ci，然后运行 npm run editor，保持服务运行。读取终端打印的本机地址，检查该地址的 /health 返回 arctave-editor，再用浏览器打开编辑器。
完成后告诉我安装目录、实际访问地址、停止服务的方法，以及下次从该目录启动的命令。
```

## 使用自己的架构文件

默认启动时会打开 `examples` 工作目录。要编辑其他目录中的文件，可以在仓库内运行下面的命令，将引号中的路径替换为已有目录。

```sh
npm run editor -- "/path/to/architectures"
```

在“文件”菜单中新建或打开 `.arctave` 文件。要把示例导出为可独立打开的 HTML，可运行以下命令。将输出文件名改为 `action-planner.json` 即可导出节点数据。

```sh
npm run generate -- examples/action-planner.arctave action-planner.html
```
