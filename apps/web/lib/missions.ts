/** Supported missions from the benchmark suite. Each can be edited before submission. */
export const missions = [
  {
    name: 'Camera hover', art: 'summit', ar: 'تحليق بالكاميرا',
    text: 'A small quadcopter carrying a 150 g camera. Take off, hover at 10 m for 20 seconds, then land.',
    arabic: 'طائرة رباعية المراوح تحمل كاميرا بوزن 150 غرامًا. أقلع وحلّق على ارتفاع 10 أمتار لمدة 20 ثانية ثم اهبط.',
  },
  {
    name: 'Roof inspection', art: 'city', ar: 'فحص الأسطح',
    text: 'A quadcopter for roof inspection carrying a 300 g sensor. Fly a 20 m square at 15 m altitude, then return and land.',
    arabic: 'طائرة رباعية المراوح لفحص الأسطح تحمل مستشعرًا بوزن 300 غرام. طر في مسار مربع طول ضلعه 20 مترًا على ارتفاع 15 مترًا ثم عد واهبط.',
  },
  {
    name: 'Farm survey', art: 'fields', ar: 'مسح المزرعة',
    text: 'A quadcopter carrying a 250 g sensor. Fly a 25 m square at 15 m altitude, then return and land.',
    arabic: 'طائرة رباعية المراوح تحمل مستشعرًا بوزن 250 غرامًا. طر في مسار مربع طول ضلعه 25 مترًا على ارتفاع 15 مترًا ثم عد واهبط.',
  },
  {
    name: 'Out and back', art: 'summit', ar: 'ذهاب وعودة',
    text: 'A lightweight quadcopter with a 100 g payload. Fly to a point 30 m north at 12 m altitude, then come back and land.',
    arabic: 'طائرة رباعية المراوح خفيفة تحمل 100 غرام. طر 30 مترًا شمالًا على ارتفاع 12 مترًا ثم عد واهبط.',
  },
  {
    name: 'Camera inspection', art: 'fields', ar: 'فحص بالكاميرا',
    text: 'A small quadcopter carrying a 200 g camera. Take off, hover at 10 m for 20 seconds, then land.',
    arabic: 'طائرة رباعية المراوح تحمل كاميرا بوزن 200 غرام. أقلع وحلّق على ارتفاع 10 أمتار لمدة 20 ثانية ثم اهبط.',
  },
  {
    name: 'Cinema octocopter', art: 'city', ar: 'تصوير سينمائي',
    text: 'An octocopter carrying a 2 kg cinema camera. Hover at 10 m, then land.',
    arabic: 'طائرة بثماني مراوح تحمل كاميرا سينمائية بوزن 2 كغ. حلّق على ارتفاع 10 أمتار ثم اهبط.',
  },
]

export function missionTitle(prompt: string) {
  const match = missions.find((m) => m.text === prompt || m.arabic === prompt)
  return match ? (match.arabic === prompt ? match.ar : match.name) : prompt
}
