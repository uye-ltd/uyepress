from typing import ClassVar


class ServiceError(Exception):
    """Base class for expected use-case failures rendered by HTTP handlers."""

    # Short name rendered as the problem type; None renders `about:blank`.
    problem_type: ClassVar[str | None] = None


class NotFoundError(ServiceError):
    """The requested resource does not exist."""


class ConflictError(ServiceError):
    """The request conflicts with the current state of a resource."""


class InvalidInputError(ServiceError):
    """The request is well-formed but its values break a business rule."""


class UnavailableError(ServiceError):
    """A backend the use case needs is not configured or not reachable."""
