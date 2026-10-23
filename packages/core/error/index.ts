export type ErrorCode =
  | 'CONFLICT'
  | 'MEDIA_PROCESSING'
  | 'NOT_FOUND'
  | 'NOTIFICATION_FEED_SNAPSHOT_EXPIRED'
  | 'PERMISSION_DENIED'
  | 'PROFILE_LIMIT_EXCEEDED'
  | 'VALIDATION';

type KosmoErrorOptions = {
  code: ErrorCode;
  message: string;
};

export class KosmoError extends Error {
  readonly code: ErrorCode;

  constructor({ code, message }: KosmoErrorOptions) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

type FieldErrorOptions = KosmoErrorOptions & {
  field?: string;
};

export class FieldError extends KosmoError {
  readonly field?: string;

  constructor({ field, ...options }: FieldErrorOptions) {
    super(options);
    this.field = field;
  }
}

export class ValidationError extends FieldError {
  constructor(message = 'Invalid input', options: { field?: string } = {}) {
    super({ code: 'VALIDATION', message, field: options.field });
  }
}

export class ConflictError extends FieldError {
  constructor({ message = 'Conflict', field }: { message?: string; field?: string } = {}) {
    super({ code: 'CONFLICT', message, field });
  }
}

export class ProfileLimitExceededError extends KosmoError {
  constructor() {
    super({ code: 'PROFILE_LIMIT_EXCEEDED', message: 'Profile limit reached' });
  }
}

export class MediaProcessingError extends FieldError {
  constructor() {
    super({
      code: 'MEDIA_PROCESSING',
      message: '이미지를 준비하고 있어요. 잠시 뒤 다시 수정해 주세요.',
      field: 'media',
    });
  }
}

export class NotFoundError extends KosmoError {
  constructor(message = 'Not found') {
    super({ code: 'NOT_FOUND', message });
  }
}

export class NotificationFeedSnapshotExpiredError extends KosmoError {
  constructor() {
    super({
      code: 'NOTIFICATION_FEED_SNAPSHOT_EXPIRED',
      message: 'Notification Feed snapshot expired',
    });
  }
}

export abstract class ForbiddenError extends KosmoError {}

export class PermissionDeniedError extends ForbiddenError {
  constructor(message = 'Permission denied') {
    super({ code: 'PERMISSION_DENIED', message });
  }
}
