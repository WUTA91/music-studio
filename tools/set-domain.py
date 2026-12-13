"""上线前把真实站点地址写进页面和 SEO 文件。

用法：
    py tools/set-domain.py https://你的域名/
    py tools/set-domain.py https://music.wujingcn.top/studio/
    py tools/set-domain.py            # 只检查，不写入

会改这四处：
    1. index.html 的 canonical、og:url、og:image / twitter:image（绝对地址）
    2. index.html 结构化数据里的 url
    3. robots.txt 的 Sitemap 行
    4. 重新生成 sitemap.xml

重复运行是安全的：同一个地址跑多次结果一样，换域名直接再跑一遍。
包里默认不含任何站点地址，所以先部署、后盖域名也不会写错东西。
"""

import datetime
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "index.html"
ROBOTS = ROOT / "robots.txt"
SITEMAP = ROOT / "sitemap.xml"


def normalize(raw: str) -> str:
    url = raw.strip()
    if not re.match(r"^https?://", url, re.I):
        url = "https://" + url
    if not url.endswith("/"):
        url += "/"
    return url


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def write(path: Path, text: str) -> None:
    path.write_text(text, encoding="utf-8", newline="\n")


def patch_index(base: str) -> list[str]:
    html = read(INDEX)
    changes = []

    if "站点地址还没定" in html:
        html = html.replace(
            "  <!-- 站点地址还没定：canonical / og:url / 绝对分享图由 tools/set-domain.py 在上线前写入 -->\n", ""
        )

    # canonical
    html = re.sub(r"[ \t]*<link rel=\"canonical\"[^>]*>\n", "", html)
    html = html.replace(
        '  <meta property="og:type"',
        f'  <link rel="canonical" href="{base}">\n\n  <meta property="og:type"',
        1,
    )
    changes.append(f"canonical → {base}")

    # og:url
    html = re.sub(r"[ \t]*<meta property=\"og:url\"[^>]*>\n", "", html)
    html = html.replace(
        '  <meta property="og:image"',
        f'  <meta property="og:url" content="{base}">\n  <meta property="og:image"',
        1,
    )
    changes.append(f"og:url → {base}")

    # 绝对分享图
    cover = base + "og-cover.webp"
    html = re.sub(
        r'(<meta property="og:image" content=")[^"]*(")',
        rf"\g<1>{cover}\g<2>",
        html,
        count=1,
    )
    html = re.sub(
        r'(<meta name="twitter:image" content=")[^"]*(")',
        rf"\g<1>{cover}\g<2>",
        html,
        count=1,
    )
    changes.append(f"og:image / twitter:image → {cover}")

    # 结构化数据
    match = re.search(
        r'(<script type="application/ld\+json">)(.*?)(</script>)',
        html,
        re.S,
    )
    if match:
        data = json.loads(match.group(2))
        data["url"] = base
        dumped = json.dumps(data, ensure_ascii=False, indent=2)
        dumped = "\n".join("  " + line for line in dumped.splitlines())
        html = html[: match.start(2)] + "\n" + dumped + "\n  " + html[match.end(2):]
        changes.append("结构化数据 url 已更新")
    else:
        changes.append("⚠ 没找到 application/ld+json 块，跳过结构化数据")

    # 收拾插入留下的空行与行尾空格
    html = re.sub(r"\n{3,}", "\n\n", html)
    html = re.sub(r"[ \t]+\n", "\n", html)

    write(INDEX, html)
    return changes


def patch_robots(base: str) -> None:
    text = read(ROBOTS)
    line = f"Sitemap: {base}sitemap.xml"
    text = re.sub(r"^Sitemap:.*$", "", text, flags=re.M)
    text = re.sub(r"\n{3,}", "\n\n", text).rstrip("\n")
    write(ROBOTS, text + "\n\n" + line + "\n")


def build_sitemap(base: str) -> None:
    today = datetime.date.today().isoformat()
    write(
        SITEMAP,
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        "  <url>\n"
        f"    <loc>{base}</loc>\n"
        f"    <lastmod>{today}</lastmod>\n"
        "    <changefreq>monthly</changefreq>\n"
        "    <priority>1.0</priority>\n"
        "  </url>\n"
        "</urlset>\n",
    )


def report() -> None:
    html = read(INDEX)
    canon = re.search(r'<link rel="canonical" href="([^"]*)"', html)
    og_image = re.search(r'<meta property="og:image" content="([^"]*)"', html)
    robots = read(ROBOTS)
    sitemap_line = re.search(r"^Sitemap: (.*)$", robots, re.M)

    print("当前状态")
    print("  canonical :", canon.group(1) if canon else "（未写入）")
    print("  og:image  :", og_image.group(1) if og_image else "（未写入）")
    print("  sitemap   :", sitemap_line.group(1) if sitemap_line else "（未写入）")
    print("  sitemap.xml 文件:", "存在" if SITEMAP.exists() else "不存在")
    if not canon:
        print("\n包是干净的，没有写死任何域名。定好地址后：")
        print("  py tools/set-domain.py https://你的域名/")


def main() -> int:
    if len(sys.argv) < 2:
        report()
        return 0

    base = normalize(sys.argv[1])
    if not re.match(r"^https?://[^/\s]+\.[^/\s]+", base):
        print("地址看起来不对，需要形如 https://example.com/ 或 https://example.com/studio/")
        return 2

    print("写入目标：", base)
    for change in patch_index(base):
        print("  ·", change)
    patch_robots(base)
    print("  · robots.txt 已追加 Sitemap 行")
    build_sitemap(base)
    print("  · sitemap.xml 已生成")
    print("\n记得把改过的文件重新上传（index.html、robots.txt、sitemap.xml），再在浏览器里看一眼分享卡片。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
