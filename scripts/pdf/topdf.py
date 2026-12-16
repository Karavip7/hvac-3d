#!/usr/bin/env python3
"""HTML -> PDF A4 альбом. usage: python3 topdf.py <kp.html> <out.pdf>"""
import asyncio, os, sys
from playwright.async_api import async_playwright
async def main(src, dst):
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page()
        await pg.goto('file://' + os.path.abspath(src)); await pg.wait_for_timeout(1500)
        await pg.pdf(path=dst, width='297mm', height='210mm', print_background=True, prefer_css_page_size=True)
        await b.close()
    print('pdf', dst, os.path.getsize(dst) // 1024, 'KB')
asyncio.run(main(sys.argv[1], sys.argv[2]))
