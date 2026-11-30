const { BadRequestError } = require('../utils/errors');

/**
 * Validates req.body, req.query, or req.params using a Zod schema.
 */
function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req[source]);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        field: issue.path.join('.') || source,
        message: issue.message,
      }));
      return next(new BadRequestError('Validation failed', details));
    }
    req[source] = parsed.data;
    return next();
  };
}

module.exports = { validate };
