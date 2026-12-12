from fastapi import APIRouter, Depends

from app.api.dependencies.auth import require_admin
from app.api.errors import PROBLEM_RESPONSES, problem_responses
from app.api.v1 import albums, auth, channels, covers, public, publishing, render, reviews

# Every route outside `auth` and `public` needs the admin session.
admin = APIRouter(dependencies=[Depends(require_admin)], responses=problem_responses(401, 403))
admin.include_router(reviews.router)
admin.include_router(covers.router)
admin.include_router(publishing.router)
admin.include_router(render.router)
admin.include_router(channels.router)
admin.include_router(albums.router)

router = APIRouter(prefix="/api/v1", responses=PROBLEM_RESPONSES)
router.include_router(auth.router)
router.include_router(public.router)
router.include_router(admin)
