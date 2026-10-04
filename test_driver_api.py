import httpx
import jwt
import asyncio

async def main():
    token = jwt.encode({'user_id': 'driver1', 'role': 'driver', 'exp': 9999999999}, 'green_corridor_jwt_2026_secure_key', algorithm='HS256')
    async with httpx.AsyncClient() as c:
        r = await c.get('http://localhost:8000/api/junctions', headers={'Authorization': f'Bearer {token}'})
        print("Status:", r.status_code)
        print("Body:", r.text)

asyncio.run(main())
