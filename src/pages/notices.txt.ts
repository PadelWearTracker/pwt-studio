import license from '../../LICENSE?raw';
import brand from '../../BRAND.md?raw';
import dependencies from '../../THIRD_PARTY_NOTICES.md?raw';

export function GET() {
  return new Response([license, brand, dependencies].join('\n\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
