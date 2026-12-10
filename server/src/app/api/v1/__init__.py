from fastapi import APIRouter

from app.api.errors import PROBLEM_RESPONSES
from app.api.v1 import albums, channels, covers, publishing, render, reviews

router = APIRouter(prefix="/api/v1", responses=PROBLEM_RESPONSES)
router.include_router(reviews.router)
router.include_router(covers.router)
router.include_router(publishing.router)
router.include_router(render.router)
router.include_router(channels.router)
router.include_router(albums.router)
