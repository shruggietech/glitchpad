import rehypeSanitize from 'rehype-sanitize';
import { unified } from 'unified';
import { sanitationSchema } from './semantic-schema';
export const officeSanitizer = unified().use(rehypeSanitize, {
  ...sanitationSchema,
  tagNames: [...sanitationSchema.tagNames, 'u', 'sub', 's', 'caption', 'tfoot'],
  attributes: {
    ...sanitationSchema.attributes,
    td: ['colSpan', 'rowSpan'],
    th: ['colSpan', 'rowSpan'],
  },
});
