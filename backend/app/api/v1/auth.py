from fastapi import APIRouter

router = APIRouter(prefix="/auth", tags=["auth"])

# В Keycloak-архитектуре логин/пароль обрабатывается самим Keycloak.
# Бэкенд только проверяет токен через зависимость get_current_user.
# Поэтому здесь нет эндпоинтов для входа (login/google/dev).
# Если в будущем понадобится специфичный эндпоинт (например, смена пароля), 
# он будет добавлен сюда.