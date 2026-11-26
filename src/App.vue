<script>
import { initScheduler, checkMissedScheduleOnResume } from './utils/scheduler.js';
import { syncKeepAliveOnLaunch } from './utils/keepAlive.js';

export default {
  onLaunch() {
    syncKeepAliveOnLaunch();
    initScheduler();
  },
  onShow() {
    checkMissedScheduleOnResume();
  },
  onHide() {}
};
</script>

<style>
page {
  background-color: #0f172a;
  color: #f1f5f9;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: 28rpx;
  box-sizing: border-box;
}

view,
text,
scroll-view,
input,
textarea,
button {
  box-sizing: border-box;
}

.card {
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 20rpx;
  padding: 28rpx;
  margin-bottom: 24rpx;
}

.btn-primary {
  background: linear-gradient(135deg, #ff6a00 0%, #ee0979 100%);
  color: #ffffff;
  border: none;
  border-radius: 14rpx;
  font-size: 28rpx;
  font-weight: 600;
}

.btn-secondary {
  background: #334155;
  color: #e2e8f0;
  border: 1px solid #475569;
  border-radius: 14rpx;
  font-size: 26rpx;
}

.tag {
  display: inline-block;
  padding: 4rpx 14rpx;
  border-radius: 8rpx;
  font-size: 22rpx;
  margin-right: 10rpx;
}
</style>
