from fastapi import APIRouter, Depends

from app.api.deps import get_current_user
from app.models import User

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/me")
async def me(user: User = Depends(get_current_user)):
    """Профиль текущего пользователя. Аутентификация — через Keycloak,
    здесь только отдаём данные из нашей БД (id, роль, имя)."""
    return {
        "id": user.id,
        "email": user.google_email,
        "google_email": user.google_email,
        "full_name": user.full_name,
        "role": user.role,
        "is_active": user.is_active,
        "telegram_id": user.telegram_id,
    }