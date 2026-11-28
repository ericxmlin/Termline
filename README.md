# Termline · GitHub Pages 电脑端

电脑浏览器里的学生计划。支持周待办、月历、手动录入、完成标记、分项提醒和 Canvas 作业导入。

## 发布到 GitHub Pages

1. 在 GitHub 新建一个仓库，例如 `Termline`。
2. 将这个文件夹里的文件上传到仓库的 `main` 分支根目录。确认 `index.html` 在仓库首页能直接看到。
3. 打开 **Settings → Pages**，将 **Source** 设为 **Deploy from a branch**，选择 **main** 和 **/(root)**，保存。
4. 在 Pages 设置页面打开 GitHub 显示的链接。普通 GitHub Pages 的网页是公开的，拿到网址的人可以打开空白计划页。每个人的事项独立保存在自己的浏览器。请把个人数据和 Canvas 专属链接留在仓库外。

使用时不需要运行 Node.js 或打开终端。改网页后提交到 GitHub，Pages 会按仓库的发布设置更新。

## 日常使用

- Canvas → Calendar → Calendar Feed，下载 `.ics`，在「导入与设置」选择文件。重新导入会更新已有作业，并保留完成状态、分类、备注和提醒。以前导入但新版文件中没有的作业会保留。
- 在「导入与设置」可以开启桌面通知。网页关闭后，可以使用导出的系统日历提醒，之后改期需手动更新系统日历。
- 待办保存在当前浏览器。清除网站数据会删除本地事项。旧网址和其他浏览器的数据不会自动迁移。

## 修改网页

- `index.html`：导航、任务编辑表单。
- `style.css`：界面样式。
- `app.js`：周清单、月历和提醒界面。
- `storage.js`、`canvas.js`、`calendar.js`：本地保存、Canvas 导入和日历导出。
