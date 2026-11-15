"""Quem é da equipe, e a revalidação disso a cada requisição.

Sem isto, uma sessão continuaria valendo depois que a pessoa saísse de LAB_ALLOWED_IDS ou perdesse o
cargo no Discord. Os cargos vêm do login (guardados em users.discord_roles) e, se DISCORD_BOT_TOKEN
estiver definido, são relidos do servidor a cada 5 min.
"""
from datetime import timedelta

import httpx

from models import now

DISCORD = "https://discord.com/api/v10"
RECHECK = timedelta(minutes=5)


def is_team(settings, user_id: str, roles: list[str]) -> bool:
    return user_id in settings.allowed_ids or bool(settings.allowed_roles & set(roles))


def discord_member_roles(settings, user_id: str) -> list[str]:
    """Cargos atuais da pessoa no servidor, lidos com o token do bot. Quem saiu do servidor não tem cargos."""
    r = httpx.get(
        f"{DISCORD}/guilds/{settings.guild_id}/members/{user_id}",
        headers={"Authorization": f"Bot {settings.bot_token}"},
        timeout=10,
    )
    if r.status_code == 404:
        return []
    r.raise_for_status()
    return r.json().get("roles", [])


def sync_roles(settings, user) -> None:
    from deps import aware  # import tardio: deps importa este módulo

    if not settings.bot_token or not user.discord_id:
        return
    if user.roles_checked_at and now() - aware(user.roles_checked_at) < RECHECK:
        return
    try:
        user.discord_roles = discord_member_roles(settings, user.discord_id)
    except httpx.HTTPError:
        return  # Discord fora do ar: vale o último valor conhecido (a sessão dura no máximo 1 dia)
    user.roles_checked_at = now()
