/*
 * 固定媒体线程的本地定时器。只等待，不持有音频、地址、传输权限或 JNI 对象。
 * 线程退出前切回普通策略。即使调度请求不获支持也可使用高精度单次唤醒。
 */
#include <jni.h>
#include <mach/mach.h>
#include <mach/mach_time.h>
#include <pthread.h>
#include <sys/event.h>
#include <unistd.h>
#include <errno.h>

static _Thread_local int timer_fd = -1;
static _Thread_local int has_constraint = 0;

static uint32_t units(uint64_t ns, mach_timebase_info_data_t scale) {
    return (uint32_t) (ns * scale.denom / scale.numer);
}

JNIEXPORT jint JNICALL Java_cn_voicelab_control_DarwinFrameTimer_open(JNIEnv *env, jclass cls) {
    if (timer_fd >= 0) return 0;
    timer_fd = kqueue();
    if (timer_fd < 0) return 0;

    mach_timebase_info_data_t scale;
    if (mach_timebase_info(&scale) != KERN_SUCCESS || !scale.numer) return 1;
    // 每 20 ms 的短计算段申请 0.75 ms 计算时间、1.5 ms 约束。只作用于本通的专用线程。
    thread_time_constraint_policy_data_t policy = {
        .period = units(20000000, scale), .computation = units(750000, scale),
        .constraint = units(1500000, scale), .preemptible = TRUE
    };
    has_constraint = thread_policy_set(pthread_mach_thread_np(pthread_self()),
        THREAD_TIME_CONSTRAINT_POLICY, (thread_policy_t)&policy,
        THREAD_TIME_CONSTRAINT_POLICY_COUNT) == KERN_SUCCESS;
    return has_constraint ? 2 : 1;
}

JNIEXPORT jboolean JNICALL Java_cn_voicelab_control_DarwinFrameTimer_waitOnce(
        JNIEnv *env, jclass cls, jlong remaining) {
    if (timer_fd < 0 || remaining <= 0 || remaining > 20000000) return JNI_FALSE;
    struct kevent change, fired;
    EV_SET(&change, 1, EVFILT_TIMER, EV_ONESHOT | EV_ADD, NOTE_NSECONDS | NOTE_CRITICAL, remaining, NULL);
    struct timespec bound = {0, remaining + 1000000};
    int count = kevent(timer_fd, &change, 1, &fired, 1, &bound);
    // 信号中断或兜底超时都回 Java 对同一个绝对时点重新计时，绝不重新等待原时长。
    if (count < 0) return errno == EINTR;
    return count == 0 || !(fired.flags & EV_ERROR);
}

JNIEXPORT jboolean JNICALL Java_cn_voicelab_control_DarwinFrameTimer_release(JNIEnv *env, jclass cls) {
    int ok = 1;
    if (has_constraint) {
        thread_standard_policy_data_t standard = {0};
        ok = thread_policy_set(pthread_mach_thread_np(pthread_self()), THREAD_STANDARD_POLICY,
            (thread_policy_t)&standard, THREAD_STANDARD_POLICY_COUNT) == KERN_SUCCESS;
        has_constraint = 0;
    }
    if (timer_fd >= 0) close(timer_fd);
    timer_fd = -1;
    return ok;
}
