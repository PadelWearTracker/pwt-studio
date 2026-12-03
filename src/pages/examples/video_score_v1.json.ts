import example from '../../../examples/video_score_v1.json?raw';

export function GET() {
  return new Response(example, { headers: { 'Content-Type': 'application/json' } });
}
