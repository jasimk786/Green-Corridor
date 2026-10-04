import asyncio
from playwright.async_api import async_playwright
import time

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(
            geolocation={"latitude": 12.285, "longitude": 76.643}, # Near Mission Hospital
            permissions=["geolocation"]
        )
        page = await context.new_page()
        
        # Go to login
        print("Navigating to login...")
        await page.goto('http://localhost:5173/')
        
        # Click driver tab
        await page.click('button[value="driver"]')
        
        # Fill in driver credentials
        await page.fill('input[id="driverId"]', '108cs21019@gmail.com')
        await page.fill('input[id="driver-ambulance"]', 'AMB-001')
        await page.fill('input[type="password"]', 'Jasim@7867')
        await page.click('button:has-text("Sign In")')
        
        # Wait for navigation to /driver
        print("Waiting for dashboard...")
        await page.wait_for_url('**/driver', timeout=10000)
        
        # Wait for signals to load (check debug box)
        print("Waiting for signals to fetch...")
        await asyncio.sleep(5) # let overpass and junction api settle
        
        debug_text = await page.locator('.p-4.bg-gray-100').text_content()
        print("DEBUG BANNER TEXT:", debug_text)
        
        # Screenshot
        await page.screenshot(path='driver_dashboard_debug.png')
        print("Saved screenshot to driver_dashboard_debug.png")
        
        await browser.close()

asyncio.run(main())
