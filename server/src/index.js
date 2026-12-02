import { createApp } from './app.js';
import { startRecurringJob } from './jobs/recurring.js';
import { startReminderJob } from './jobs/reminders.js';

const port = Number(process.env.PORT || 3000);
createApp().listen(port, () => console.log(`家暮らし API 已啟動：http://localhost:${port}`));
startRecurringJob(Number(process.env.RECURRING_INTERVAL_MIN ?? 60));
startReminderJob(Number(process.env.REMINDER_INTERVAL_MIN ?? 60));
