import type { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // 1. 设置跨域与缓存控制（性能优化：5分钟内相同请求走 Vercel 边缘缓存，减轻 Google API 压力）
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate');

  const CALENDAR_ID = 'ec1713fdcc59676941bf60f19f66d33a4b27c6bd897985a65970e247debcf969@group.calendar.google.com';
  const API_KEY = 'AIzaSyDKePN-Rs-F6UfmM9zKeoPhQFOjTIh0EPE';

  if (!CALENDAR_ID || !API_KEY) {
    return res.status(500).json({
      success: false,
      error: 'Server configuration error: Missing Calendar credentials.'
    });
  }

  // 2. 获取并校验前端传参（防止非法参数注入）
  const { timeMin, timeMax } = req.query;

  // 默认获取当前月份前后的一段时间，防止参数为空
  const now = new Date();
  const defaultTimeMin = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString();
  const defaultTimeMax = new Date(now.getFullYear(), now.getMonth() + 2, 0).toISOString();

  const finalTimeMin = (typeof timeMin === 'string' ? timeMin : defaultTimeMin);
  const finalTimeMax = (typeof timeMax === 'string' ? timeMax : defaultTimeMax);

  try {
    const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      CALENDAR_ID
    )}/events?key=${API_KEY}&singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(
      finalTimeMin
    )}&timeMax=${encodeURIComponent(finalTimeMax)}`;

    const response = await fetch(url);

    // 3. 完备的异常处理：防止 Google 返回非 JSON 格式的错误页导致程序崩溃
    const contentType = response.headers.get('content-type');
    if (!contentType || !contentType.includes('application/json')) {
      throw new Error(`Google Calendar API returned unexpected format (Status: ${response.status})`);
    }

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error?.message || 'Failed to fetch Google Calendar events');
    }

    // 4. 数据清洗：轻量化输出，保障前端 UI 渲染性能
    const events = (data.items || []).map((item: any) => ({
      id: item.id,
      title: item.summary || 'Untitled Event',
      description: item.description || '',
      location: item.location || '',
      startTime: item.start.dateTime || item.start.date,
      endTime: item.end.dateTime || item.end.date,
      isAllDay: !item.start.dateTime,
    }));

    return res.status(200).json({ success: true, events });

  } catch (error: any) {
    // 5. 错误日志留存（便于配合你前面提到的记录系统进行监控）
    console.error('[Calendar API Error]:', error.message);
    return res.status(500).json({
      success: false,
      error: 'Internal server error while fetching calendar events.'
    });
  }
}