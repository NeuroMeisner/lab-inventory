"""Разовое извлечение текста из уже загруженных документов.

Запуск: python -m app.reindex_library [--force]
"""
import argparse
import asyncio

from sqlalchemy import func, select

from app.database import SessionLocal
from app.models import Document
from app.services import library_storage as storage
from app.services.library_text import extract_text


async def run(force: bool) -> None:
    async with SessionLocal() as db:
        stmt = select(Document) if force else select(Document).where(Document.content_text.is_(None))
        docs = (await db.execute(stmt.order_by(Document.id))).scalars().all()
        done = 0
        for doc in docs:
            path = storage.path_for(doc.stored_name)
            text = extract_text(path, doc.mime_type) if path.exists() else None
            doc.content_text = text
            if text:
                done += 1
            await db.commit()
        remaining = await db.scalar(
            select(func.count()).select_from(Document).where(Document.content_text.is_(None))
        )
    print(f"Indexed {done} of {len(docs)} documents · without text: {remaining}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    asyncio.run(run(args.force))