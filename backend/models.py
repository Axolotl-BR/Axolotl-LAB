"""Modelos. Datas em UTC. Papéis: ADMIN > MANAGER > MEMBER (checados no backend, nunca só no front)."""
from datetime import date, datetime, timezone

from sqlalchemy import JSON, Date, DateTime, ForeignKey, Index, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

ROLES = ("ADMIN", "MANAGER", "MEMBER")


def now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    # o ID do Discord é o identificador; nome de usuário muda e não serve de chave
    discord_id: Mapped[str | None] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(100))
    avatar: Mapped[str | None] = mapped_column(String(64))
    role: Mapped[str] = mapped_column(String(10), default="MEMBER")
    # Lab ID: login próprio (e-mail + senha), sem depender do Discord
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str | None] = mapped_column(String(200))
    active: Mapped[bool] = mapped_column(default=True)
    # cargos do Discord na última leitura (login ou sync); base da revalidação de acesso
    discord_roles: Mapped[list] = mapped_column(JSON, default=list)
    roles_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    sessions: Mapped[list["Session"]] = relationship(back_populates="user", cascade="all, delete-orphan")


class Session(Base):
    """Sessão no servidor: o cookie leva só um token aleatório; aqui fica o hash dele (revogável)."""

    __tablename__ = "sessions"
    __table_args__ = (Index("ix_sessions_user_id", "user_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    user_agent: Mapped[str | None] = mapped_column(String(200))

    user: Mapped[User] = relationship(back_populates="sessions")


STATUSES = ("PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "ARCHIVED")
PRIORITIES = ("LOW", "MEDIUM", "HIGH", "URGENT")
CATEGORIES = ("WEBSITE", "BOT", "DESIGN_SYSTEM", "TOOL", "GAME", "INFRA", "OTHER")


class ProjectMember(Base):
    __tablename__ = "project_members"

    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)


class Project(Base):
    """Project Space. O slug nasce do nome e nunca muda (é o endereço da página). Arquivar = status ARCHIVED."""

    __tablename__ = "projects"
    __table_args__ = (Index("ix_projects_status", "status"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(60), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    description: Mapped[str] = mapped_column(String(500), default="")
    icon: Mapped[str] = mapped_column(String(30), default="folder")
    color: Mapped[str] = mapped_column(String(7), default="#8F00FF")
    category: Mapped[str] = mapped_column(String(20), default="OTHER")
    status: Mapped[str] = mapped_column(String(12), default="PLANNING")
    priority: Mapped[str] = mapped_column(String(10), default="MEDIUM")
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    tech: Mapped[list] = mapped_column(JSON, default=list)
    repo_url: Mapped[str | None] = mapped_column(String(200))
    due_date: Mapped[date | None] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)

    owner: Mapped[User | None] = relationship()
    members: Mapped[list[User]] = relationship(secondary="project_members", order_by="User.name")


TASK_STATUSES = ("BACKLOG", "TODO", "IN_PROGRESS", "IN_REVIEW", "DONE")


class Task(Base):
    """Tarefa de um Project Space. Apagar o projeto apaga as tarefas; apagar a pessoa só limpa o responsável."""

    __tablename__ = "tasks"
    __table_args__ = (Index("ix_tasks_project_id", "project_id"), Index("ix_tasks_assignee_id", "assignee_id"))

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(String(5000), default="")
    status: Mapped[str] = mapped_column(String(12), default="TODO")
    priority: Mapped[str] = mapped_column(String(10), default="MEDIUM")
    assignee_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    due_date: Mapped[date | None] = mapped_column(Date)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)

    project: Mapped[Project] = relationship()
    assignee: Mapped[User | None] = relationship(foreign_keys=[assignee_id])
    created_by: Mapped[User | None] = relationship(foreign_keys=[created_by_id])


INVITE_ROLES = ("MANAGER", "MEMBER")  # ADMIN só nasce de LAB_ALLOWED_IDS (SPEC-0.5.0 §2)


class Invite(Base):
    """Link de uso único: convite (cria conta Lab ID) ou redefinição de senha. Só o hash do token fica aqui."""

    __tablename__ = "invites"

    id: Mapped[int] = mapped_column(primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    kind: Mapped[str] = mapped_column(String(8))  # INVITE | RESET
    email: Mapped[str | None] = mapped_column(String(254))
    role: Mapped[str] = mapped_column(String(10), default="MEMBER")
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    user: Mapped[User | None] = relationship(foreign_keys=[user_id])


class StoredFile(Base):
    """Arquivo enviado. O conteúdo fica em data/files/<stored_name>; o nome original só serve para exibir."""

    __tablename__ = "files"
    __table_args__ = (Index("ix_files_project_id", "project_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(200))
    stored_name: Mapped[str] = mapped_column(String(64), unique=True)
    size: Mapped[int] = mapped_column()
    mime: Mapped[str] = mapped_column(String(100))
    uploaded_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    project: Mapped[Project | None] = relationship()
    uploaded_by: Mapped[User | None] = relationship()


ENTRY_KINDS = ("IN", "OUT")


class FinanceEntry(Base):
    """Lançamento financeiro em centavos de real (inteiro: nada de float com dinheiro)."""

    __tablename__ = "finance_entries"
    __table_args__ = (Index("ix_finance_entries_date", "date"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(3))
    amount_cents: Mapped[int] = mapped_column()
    description: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(40), default="")
    date: Mapped[date] = mapped_column(Date)
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"))
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    project: Mapped[Project | None] = relationship()
    created_by: Mapped[User | None] = relationship()


# quem vê cada registro do histórico: TEAM = todo logado, MANAGER = ADMIN e MANAGER, ADMIN = só ADMIN
SCOPES = {"ADMIN": ("TEAM", "MANAGER", "ADMIN"), "MANAGER": ("TEAM", "MANAGER"), "MEMBER": ("TEAM",)}


class Activity(Base):
    """Histórico (Activity): quem fez o quê, quando e em qual projeto. Também é o registro de auditoria.

    Só nome da coisa e o que mudou: nunca senha, token ou conteúdo de arquivo.
    """

    __tablename__ = "activity"
    __table_args__ = (Index("ix_activity_project_id", "project_id"), Index("ix_activity_action_at", "action", "at"))

    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(40))
    scope: Mapped[str] = mapped_column(String(8), default="TEAM")
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"))
    subject: Mapped[str] = mapped_column(String(200), default="")
    detail: Mapped[dict] = mapped_column(JSON, default=dict)
    ip: Mapped[str | None] = mapped_column(String(64))

    actor: Mapped[User | None] = relationship()
    project: Mapped[Project | None] = relationship()


class Todo(Base):
    """Lista pessoal de afazeres: só o dono vê e mexe (checado na consulta, por user_id)."""

    __tablename__ = "todos"
    __table_args__ = (Index("ix_todos_user_id", "user_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(200))
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class CalendarEvent(Base):
    """Data importante posta à mão no calendário (lançamento, evento da comunidade). Feriados são calculados."""

    __tablename__ = "calendar_events"
    __table_args__ = (Index("ix_calendar_events_date", "date"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(120))
    date: Mapped[date] = mapped_column(Date)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    created_by: Mapped[User | None] = relationship()


MONITOR_KINDS = ("HTTP", "HEARTBEAT")


class Monitor(Base):
    """Serviço monitorado (Infrastructure). HTTP: o Lab chama a URL. HEARTBEAT: o serviço chama o Lab.

    Do heartbeat só o hash do token fica aqui. Status: UNKNOWN (sem dado ainda), UP ou DOWN.
    """

    __tablename__ = "monitors"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(10))
    url: Mapped[str | None] = mapped_column(String(300))
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    interval_s: Mapped[int] = mapped_column(default=300)
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"))
    paused: Mapped[bool] = mapped_column(default=False)
    status: Mapped[str] = mapped_column(String(8), default="UNKNOWN")
    fails: Mapped[int] = mapped_column(default=0)  # falhas seguidas
    last_check_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_latency_ms: Mapped[int | None] = mapped_column()
    last_error: Mapped[str] = mapped_column(String(200), default="")
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    project: Mapped[Project | None] = relationship()


class MonitorCheck(Base):
    """Uma checagem (ou batida de heartbeat). Guardada 35 dias: é dela que sai o uptime."""

    __tablename__ = "monitor_checks"
    __table_args__ = (Index("ix_monitor_checks_monitor_at", "monitor_id", "at"), Index("ix_monitor_checks_at", "at"))

    id: Mapped[int] = mapped_column(primary_key=True)
    monitor_id: Mapped[int] = mapped_column(ForeignKey("monitors.id", ondelete="CASCADE"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    ok: Mapped[bool] = mapped_column()
    latency_ms: Mapped[int | None] = mapped_column()
    code: Mapped[int | None] = mapped_column()
    error: Mapped[str] = mapped_column(String(200), default="")


class Incident(Base):
    """Período fora do ar: abre na queda, fecha na volta."""

    __tablename__ = "incidents"
    __table_args__ = (Index("ix_incidents_monitor_id", "monitor_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    monitor_id: Mapped[int] = mapped_column(ForeignKey("monitors.id", ondelete="CASCADE"))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cause: Mapped[str] = mapped_column(String(200), default="")

    monitor: Mapped[Monitor] = relationship()


RELEASE_KINDS = ("RELEASE", "DEPLOY")


class Release(Base):
    """Release (versão publicada) ou deploy (versão posta num ambiente) de um projeto. Manual ou via /hooks/deploy."""

    __tablename__ = "releases"
    __table_args__ = (Index("ix_releases_project_at", "project_id", "at"), Index("ix_releases_at", "at"))

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(8), default="RELEASE")
    version: Mapped[str] = mapped_column(String(40))
    title: Mapped[str] = mapped_column(String(120), default="")
    notes: Mapped[str] = mapped_column(String(2000), default="")
    environment: Mapped[str] = mapped_column(String(30), default="")
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    source: Mapped[str] = mapped_column(String(10), default="manual")  # manual | api
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    project: Mapped[Project] = relationship()
    created_by: Mapped[User | None] = relationship()


class CommunityDay(Base):
    """Um dia da comunidade no Discord (horário de Brasília), contado pelo ALT: membros, entradas e saídas.

    Só número: quem entrou não é guardado. A moderação vai para o histórico (Activity), visível a gestores.
    """

    __tablename__ = "community_days"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    members: Mapped[int | None] = mapped_column()  # o último total que o bot mandou no dia
    joins: Mapped[int] = mapped_column(default=0)
    leaves: Mapped[int] = mapped_column(default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class SiteDay(Base):
    """Um dia do site axolotl-br (horário de Brasília), somado pelo servidor do site e mandado a cada minuto.

    Só número agregado: nenhum visitante, IP ou identificador chega ao Lab.
    """

    __tablename__ = "site_days"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    pageviews: Mapped[int] = mapped_column(default=0)
    sessions: Mapped[int] = mapped_column(default=0)  # abas novas (sessionStorage), não pessoas
    discord_clicks: Mapped[int] = mapped_column(default=0)
    mobile: Mapped[int] = mapped_column(default=0)
    desktop: Mapped[int] = mapped_column(default=0)
    online: Mapped[int | None] = mapped_column()  # abas abertas no último minuto, no último envio
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class SitePage(Base):
    __tablename__ = "site_pages"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    path: Mapped[str] = mapped_column(String(100), primary_key=True)
    views: Mapped[int] = mapped_column(default=0)


class SiteSource(Base):
    __tablename__ = "site_sources"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    source: Mapped[str] = mapped_column(String(40), primary_key=True)
    campaign: Mapped[str] = mapped_column(String(40), primary_key=True, default="")
    sessions: Mapped[int] = mapped_column(default=0)
