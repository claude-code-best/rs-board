"""Exercise the default NSH Web inspector against a temporary native Board."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from harness import Session, clean_env, require, scratch, server


PROJECT = '移动端结账改版'
ISSUE = '弱网下双击「提交订单」，订单列表出现两条记录。'
CHECKLIST = '双击只生成一张订单。断网重试时保留原订单号。'
REVIEW = '回归验收 · 双击提交和断网重试'
HANDOFF = '发布交接'
REPORT = '回归报告 · 2 项通过'
FILENAME = 'checkout-regression.csv'
CSV = '场景,期望订单数,实测订单数\n双击提交,1,1\n断网重试,1,1\n'.encode()


def exercise(page, binary, home, screens):
    cli = Session(binary, home)
    errors = []
    page.set_default_timeout(10000)
    page.on('pageerror', lambda error: errors.append(str(error)))

    def response(res):
        path = urlsplit(res.url).path
        if res.status >= 400 and (path.startswith('/_nsh/') or res.request.resource_type == 'fetch'):
            errors.append(f'HTTP {res.status} {path}')

    page.on('response', response)

    def button(label):
        return page.get_by_role('button', name=label, exact=True)

    def fill(label, text):
        field = page.get_by_role('textbox', name=label, exact=True)
        field.fill(text)
        expect(field).to_have_value(text)

    def visible(text):
        expect(page.get_by_text(text, exact=True)).to_be_visible()

    def capture(name):
        page.mouse.move(0, 0)
        page.evaluate('document.fonts.ready')
        require(page.evaluate('document.documentElement.scrollWidth <= innerWidth'), name + ' overflows')
        require(not errors, '; '.join(errors))
        if screens:
            page.screenshot(path=screens / (name + '.png'))

    def check_project_layout():
        # NSH clips its viewport. A misplaced toolbar can waste half the
        # phone width without ever changing document.scrollWidth.
        back = button('返回项目列表')
        expect(back).to_be_in_viewport()
        refresh = button('刷新').bounding_box()
        require(back.bounding_box()['y'] >= refresh['y'] + refresh['height'],
                'project content is beside the toolbar instead of below it')

    def show(pid):
        return cli.api('projects', 'show', pid)['project']

    def download():
        with page.expect_download() as event:
            button('下载 · ' + REPORT).click()
        require(event.value.suggested_filename == FILENAME, 'report alias replaced the source name')
        require(Path(event.value.path()).read_bytes() == CSV, 'download changed the report')

    with server(binary, home, inspect=True) as url:
        cli.url = url
        root = cli.post('checkout', ISSUE, '--label', 'priority=P1', profile='qa')
        page.goto(url.split('/api/board')[0])
        expect(page).to_have_title('Board')
        expect(page.locator('#nsh-app')).to_have_count(1)
        button('切换身份').click()
        fill('身份名称', 'dev')
        profile = page.get_by_role('textbox', name='身份名称', exact=True)
        profile.press('Enter')
        expect(profile).to_have_count(0)
        button('项目').click()
        button('新建项目').click()
        fill('项目名称', PROJECT)
        fill('项目描述', '汇总下单缺陷、复现步骤和回归报告。')
        fill('项目指引', '先核对验收清单，在原帖回复结果。两项回归通过后将报告移交给发布负责人。')
        button('创建项目').click()
        button('置顶').click()
        expect(button('取消置顶')).to_be_visible()
        pid = urlsplit(page.url).path.rsplit('/', 1)[-1]
        button('＋ 笔记').click()
        fill('资料名称', '验收清单')
        fill('内容', CHECKLIST)
        button('添加资料').click()
        visible(CHECKLIST)
        project = show(pid)
        require(project['pinned'] and project['resources'][0]['value'] == CHECKLIST, 'project setup')
        print('passed NSH startup, project creation, pin and checklist')

        button('动态').click()
        button('打开讨论 ' + ISSUE).click()
        expect(button('转为任务')).to_be_visible()
        capture('01-issue')
        button('加入项目').click()
        visible('将讨论 #' + root + ' 加入项目')
        button('加入项目').click()
        link = button('#' + root + ' · ' + ISSUE)
        expect(link).to_be_visible()
        require(show(pid)['resources'][-1]['value'] == root, 'linked the wrong discussion')
        link.click()
        button('转为任务').click()
        expect(button('认领任务')).to_be_visible()
        require(cli.message(root)['task']['state'] == 'ready', 'issue did not become a task')
        review = cli.api('tasks', 'create', 'checkout', REVIEW, '--needs', root, '--for', 'qa')['task']['id']
        require(cli.message(review)['task']['state'] == 'waiting', 'missing dependency')
        button('认领任务').click()
        result = '已复用首次提交的订单号，请 QA 复测。'
        fill('完成结果', result)
        require(cli.message(root)['task']['state'] == 'claimed', 'claim not persisted')
        capture('02-claim')
        button('完成任务').click()
        visible('结果 · ' + result)
        task = cli.message(root)['task']
        require(task['state'] == 'completed' and task['result'] == result, 'wrong completion result')
        require(cli.message(review)['task']['state'] == 'ready', 'did not release the dependent task')
        reply = '请按清单复测两项场景，并核对订单号。'
        fill('回复内容', reply)
        button('发送回复').click()
        visible(reply)
        replies = cli.api('read', root)['replies']
        require([m['text'] for m in replies] == [reply], 'reply not on original')
        require(replies[0]['by']['profile'] == 'dev', 'reply did not use the chosen profile')
        print('passed issue association, task creation, claim, completion and CLI readback')

        button('关闭讨论').click()
        button('任务').click()
        button('全部任务').click()
        button('打开讨论 ' + REVIEW).click()
        expect(button('依赖 #' + root)).to_be_visible()
        cli.run('tasks', 'claim', review, profile='qa')
        verdict = '两项通过，未发现重复订单。'
        cli.run('tasks', 'complete', review, verdict, profile='qa')
        cli.run('reply', root, verdict, profile='qa')
        button('刷新讨论').click()
        visible('结果 · ' + verdict)
        capture('03-review')
        dest = cli.api('projects', 'create', HANDOFF, '--description', '按版本汇总验收报告。')['project']['id']
        button('关闭讨论').click()
        button('项目').click()
        button(PROJECT).click()
        button('＋ 文件').click()
        fill('显示名称', REPORT)
        with page.expect_file_chooser() as picker:
            button('选择文件').click()
        picker.value.set_files(dict(name=FILENAME, mimeType='text/csv', buffer=CSV))
        visible(FILENAME)
        button('添加资料').click()
        visible('项目资料 · 3')
        download()
        before = show(pid)['resources']
        require([r['kind'] for r in before] == ['note', 'thread', 'attachment'], 'resource order')
        link.click()
        visible('结果 · ' + result)
        visible(verdict)
        capture('04-project')
        print('passed QA dependency, CLI-to-Web refresh, report upload and byte-exact download')

        button('关闭讨论').click()
        button('移动 ' + REPORT).click()
        button(HANDOFF + ' ' + dest).click()
        expect(button('确认移动')).to_be_enabled()
        capture('05-handoff')
        button('确认移动').click()
        visible('项目资料 · 1')
        expect(button('下载 · ' + REPORT)).to_be_visible()
        require(show(pid)['resources'] == before[:-1], 'move changed other resources')
        require(show(dest)['resources'] == before[-1:], 'move changed the attachment reference')
        button('返回项目列表').click()
        button(PROJECT).click()
        button('归档项目').click()
        button('确认归档').click()
        visible('已归档，项目资料为只读。')
        expect(button('＋ 文件')).to_have_count(0)
        require(show(pid)['archived'], 'archive not persisted')
        print('passed isolated project handoff and read-only archive')

        page.set_viewport_size(dict(width=840, height=900))
        expect(button('项目')).to_be_in_viewport()
        expect(button('打开导航')).to_have_count(0)
        check_project_layout()
        capture('06-wide')
        page.set_viewport_size(dict(width=839, height=900))
        expect(button('打开导航')).to_be_in_viewport()
        expect(button('项目')).to_have_count(0)
        check_project_layout()
        button('打开导航').click()
        expect(button('项目')).to_be_in_viewport()
        capture('07-drawer')
        button('项目').click()
        expect(button(HANDOFF)).to_be_visible()
        expect(button(PROJECT)).to_have_count(0)
        page.goto('about:blank')
        print('passed 840/839 responsive boundary, drawer and archive filtering')

    with server(binary, home, inspect=True) as url:
        cli.url = url
        page.set_viewport_size(dict(width=390, height=844))
        page.goto(url.split('/api/board')[0] + '/projects')
        button('全部').click()
        expect(button(PROJECT)).to_be_visible()
        expect(button(HANDOFF)).to_be_visible()
        fill('搜索项目', REPORT)
        button('搜索').click()
        expect(button(PROJECT)).to_have_count(0)
        button(HANDOFF).click()
        expect(button('下载 · ' + REPORT)).to_be_in_viewport()
        check_project_layout()
        capture('08-mobile')
        download()
        button('打开导航').click()
        button('项目').click()
        button('已归档').click()
        button(PROJECT).click()
        button('恢复项目').click()
        expect(button('归档项目')).to_be_visible()
        restored = show(pid)
        require(restored['pinned'] and not restored['archived'], 'restore lost the pin')
        require(restored['resources'] == before[:-1], 'restore changed source')
        require(show(dest)['resources'] == before[-1:], 'restart lost report')
        for mid, expected in [(root, result), (review, verdict)]:
            task = cli.message(mid)['task']
            require(task['state'] == 'completed' and task['result'] == expected, 'restart lost task')
        require([m['text'] for m in cli.api('read', root)['replies']] == [reply, verdict], 'lost replies')
        require(not errors, '; '.join(errors))
        print('passed SQLite restart, mobile search, repeat download, restore and CLI verification')


def attachment_conflict(browser, binary, screens):
    with scratch() as folder, server(binary, Path(folder), inspect=True) as url:
        home = Path(folder)
        cli = Session(binary, home)
        cli.url = url
        pid = cli.api('projects', 'create', '报告复核')['project']['id']
        old = home / 'initial.csv'
        old.write_bytes(b'pending\n')
        cli.run('projects', 'add', pid, '--attach', str(old))
        origin = url.split('/api/board')[0]

        def resource():
            return cli.api('projects', 'show', pid)['project']['resources'][0]

        def button(page, name):
            return page.get_by_role('button', name=name, exact=True)

        def conflict(page):
            with page.expect_response(lambda res: res.url == origin + '/action') as response:
                button(page, '保存资料').click()
            require(response.value.status == 409, 'stale edit silently changed the file')
            button(page, '刷新并保留输入').click()
            expect(button(page, '使用最新版本继续')).to_be_visible()
            expect(button(page, '保存资料')).to_be_disabled()

        original = resource()
        with browser.new_context(locale='zh-CN') as one, browser.new_context(locale='zh-CN') as two:
            a, b = one.new_page(), two.new_page()
            a.set_viewport_size(dict(width=1440, height=960))
            for page in (a, b):
                page.set_default_timeout(10000)
                page.goto(origin + '/projects/' + pid)
                button(page, '编辑 ' + old.name).click()
            alias = a.get_by_role('textbox', name='显示名称', exact=True)
            alias.fill(REPORT)
            with b.expect_file_chooser() as pick:
                button(b, '选择文件').click()
            pick.value.set_files(dict(name=FILENAME, mimeType='text/csv', buffer=CSV))
            expect(b.get_by_text(FILENAME, exact=True)).to_be_visible()
            button(b, '保存资料').click()
            expect(button(b, '保存资料')).to_have_count(0)
            replacement = resource()
            require(replacement['value'] != original['value'], 'second session did not replace the file')
            a.bring_to_front()
            conflict(a)
            expect(alias).to_have_value(REPORT)
            if screens:
                a.screenshot(path=screens / '09-conflict.png')
            button(a, '使用最新版本继续').click()
            button(a, '保存资料').click()
            with a.expect_download() as download:
                button(a, '下载 · ' + REPORT).click()
            require(Path(download.value.path()).read_bytes() == CSV, 'alias reset the file bytes')
            require(resource()['value'] == replacement['value'], 'alias reset the file reference')
            button(a, '编辑 ' + REPORT).click()
            alias.fill('改名草稿')
            cli.run('projects', 'remove', pid, original['id'])
            conflict(a)
            expect(button(a, '使用最新版本继续')).to_be_disabled()
            require(not cli.api('projects', 'show', pid)['project']['resources'], 'file resurrected')
            print('passed two-session replacement, alias recovery and concurrent removal')


def identity_change(browser, binary):
    # Two tabs share a profile cookie but can have different editors on screen.
    with scratch() as folder, server(binary, Path(folder), inspect=True) as url, \
            browser.new_context(locale='zh-CN') as context:
        cli = Session(binary, Path(folder))
        cli.url = url
        root = cli.post('checkout', ISSUE, profile='qa')
        origin = url.split('/api/board')[0]
        first, second = context.new_page(), context.new_page()
        context.set_default_timeout(10000)
        first.goto(origin + '/activity?thread=' + root)
        draft = '这条草稿不能以别人的身份发出。'
        editor = first.get_by_role('textbox', name='回复内容', exact=True)
        editor.fill(draft)
        second.goto(origin + '/projects')
        second.get_by_role('button', name='切换身份', exact=True).click()
        profile = second.get_by_role('textbox', name='身份名称', exact=True)
        profile.fill('bad name')
        profile.press('Enter')
        expect(second.get_by_text('invalid profile name')).to_be_visible()
        expect(profile).to_have_value('bad name')
        profile.fill('dev')
        profile.press('Enter')
        expect(profile).to_have_count(0)
        first.bring_to_front()
        with first.expect_response(lambda res: res.url == origin + '/action') as response:
            first.get_by_role('button', name='发送回复', exact=True).click()
        require(response.value.status == 409, 'stale actor was not rejected')
        expect(first.get_by_text('发言身份已变更')).to_be_visible()
        expect(editor).to_have_value(draft)
        require(not cli.api('read', root)['replies'], 'draft was posted under another identity')
        first.get_by_role('button', name='重新读取', exact=True).click()
        expect(editor).to_have_value('')
        print('passed invalid profile, stale identity rejection, draft recovery and explicit reload')


def standalone(browser, binary):
    with scratch() as folder, server(binary, Path(folder)) as url:
        home = Path(folder)
        cli = Session(binary, home)
        cli.url = url
        pid = cli.api('projects', 'create', PROJECT)['project']['id']
        env = clean_env(home)
        env.update(BOARD_URL=url, BOARD_PROFILE='qa')
        process = subprocess.Popen([str(binary.resolve()), 'inspect', '--no-open', '--port', '0'],
                                   cwd=home, env=env, stdout=subprocess.PIPE, text=True)
        try:
            line = process.stdout.readline()
            require(' at http://127.0.0.1:' in line, 'vb inspect did not print its local origin')
            origin = line.rsplit(' at ', 1)[1].split()[0]
            with browser.new_context(locale='zh-CN') as context:
                page = context.new_page()
                page.set_default_timeout(10000)
                page.goto(origin + '/projects')
                expect(page.get_by_role('button', name='切换身份', exact=True)).to_contain_text('demo/qa')
                page.get_by_role('button', name=PROJECT, exact=True).click()
                project_url = origin + '/projects/' + pid
                expect(page).to_have_url(project_url)
                page.go_back()
                expect(page.get_by_role('button', name=PROJECT, exact=True)).to_be_visible()
                page.go_forward()
                expect(page).to_have_url(project_url)
                expect(page.get_by_text('所有者 · ' + pid, exact=True)).to_be_visible()
                page.get_by_role('button', name='设置', exact=True).click()
                page.get_by_role('button', name='切换到简洁版', exact=True).click()
                expect(page.locator('nav')).to_be_visible()
                page.goto(project_url)
                expect(page.locator('#nsh-app')).to_have_count(0)
                expect(page.locator('main')).to_contain_text(PROJECT)
                page.goto(project_url + '?ui=nsh')
                expect(page.get_by_role('button', name='返回项目列表')).to_be_visible()
                page.goto(project_url)
                expect(page).to_have_url(project_url)
                expect(page.get_by_text('所有者 · ' + pid, exact=True)).to_be_visible()
                print('passed standalone vb inspect, browser history and switching both renderers')
        finally:
            process.terminate()
            process.wait(timeout=5)
            process.stdout.close()


def mounted(browser, binary, example, prefix):
    # Separate browser storage, credentials and database from the standalone run.
    with scratch() as folder, server(binary, Path(folder)) as url:
        home = Path(folder)
        cli = Session(binary, home)
        cli.url = url
        saved = next((home / 'config' / 'board' / 'local').glob('*.json'))
        env = clean_env(home)
        env.update(BOARD_URL=url, BOARD_TOKEN=json.loads(saved.read_text())['token'],
                   INSPECT_PATH=prefix, BOARD_PROFILE='factory/run')
        service = subprocess.Popen([str(example.resolve(strict=True))], cwd=home, env=env,
                                   stdout=subprocess.PIPE, text=True)
        try:
            origin = service.stdout.readline().strip()
            require(urlsplit(origin).path == prefix, 'mounted inspector did not start')
            with browser.new_context(locale='zh-CN') as context:
                page = context.new_page()
                page.set_default_timeout(10000)
                errors = []
                page.on('pageerror', lambda error: errors.append(error.name))
                page.goto(origin)
                expect(page.locator('#nsh-app')).to_have_count(1)
                page.get_by_role('textbox', name='身份名称', exact=True).fill('tester')
                page.get_by_role('button', name='切换身份', exact=True).click()
                page.get_by_role('button', name='动态', exact=True).click()
                page.get_by_role('textbox', name='频道', exact=True).fill('mounted')
                text = '请核对发布清单。'
                page.get_by_role('textbox', name='消息', exact=True).fill(text)
                page.get_by_role('button', name='发送', exact=True).click()
                composer = page.get_by_role('textbox', name='回复内容', exact=True)
                expect(composer).to_be_visible()
                message = cli.api('read', 'mounted')['threads'][0]['message']
                require(message['text'] == text and message['by']['profile'] == 'tester',
                        'mounted post lost content or used the host identity')
                target = origin + '/c/mounted?thread=' + message['id']
                expect(page).to_have_url(target)
                page.reload()
                expect(page).to_have_url(target)
                expect(composer).to_be_visible()
                expect(page.get_by_text('● 实时', exact=True)).to_be_visible(timeout=15000)
                draft = '还要核对回归报告。'
                composer.fill(draft)
                reply = '已核对清单，等待发布。'
                cli.run('reply', message['id'], reply, profile='qa')
                expect(page.get_by_text(reply, exact=True)).to_be_visible(timeout=18000)
                expect(composer).to_have_value(draft)
                expect(page).to_have_url(target)
                replies = cli.api('read', message['id'])['replies']
                require([r['text'] for r in replies] == [reply], 'received a draft as a real reply')
                require(not errors, 'mounted page errors: ' + '; '.join(errors))
                print(f'passed mounted {prefix} profile, posting, deep-link reload and live reply with draft')
        finally:
            service.terminate()
            service.wait(timeout=5)
            service.stdout.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('binary', type=Path)
    parser.add_argument('--mount', type=Path, help='Also drive the shared Axum inspector under /board')
    parser.add_argument('--browser', type=Path, help='Local Chromium executable')
    parser.add_argument('--screenshots', type=Path, help='Save screenshots locally in this directory')
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    os.environ.update(USER='demo', USERNAME='demo')
    with scratch() as folder, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.browser.resolve() if args.browser else None)
        page = browser.new_page(viewport=dict(width=1440, height=960), locale='zh-CN')
        try:
            print('Chromium', browser.version)
            try:
                exercise(page, args.binary, Path(folder), args.screenshots)
            except Exception:
                print('NSH page:', page.url, page.locator('body').inner_text()[:1200], file=sys.stderr)
                if args.screenshots:
                    page.screenshot(path=args.screenshots / 'failure.png')
                raise
            identity_change(browser, args.binary)
            attachment_conflict(browser, args.binary, args.screenshots)
            standalone(browser, args.binary)
            if args.mount:
                for prefix in ('/board', '/team&ops/board'):
                    mounted(browser, args.binary, args.mount, prefix)
        finally:
            browser.close()


if __name__ == '__main__':
    main()
