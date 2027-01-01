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
static _Thread_local mach_timebase_info_data_t scale;

// 只在当前线程打开后使用。长时间开机时先做宽乘法，防止时间戳换算溢出。
static uint64_t now_ns(void) {
    return (uint64_t)((__uint128_t)mach_absolute_time() * scale.numer / scale.denom);
}

JNIEXPORT jlong JNICALL Java_cn_voicelab_control_DarwinFrameTimer_now(JNIEnv *env, jclass cls) {
    return now_ns();
}

static uint32_t units(uint64_t ns, mach_timebase_info_data_t scale) {
    return (uint32_t) (ns * scale.denom / scale.numer);
}

JNIEXPORT jint JNICALL Java_cn_voicelab_control_DarwinFrameTimer_open(JNIEnv *env, jclass cls) {
    if (timer_fd >= 0) return 0;
    timer_fd = kqueue();
    if (timer_fd < 0) return 0;

    if (mach_timebase_info(&scale) != KERN_SUCCESS || !scale.numer || !scale.denom) {
        close(timer_fd);
        timer_fd = -1;
        return 0;
    }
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
        JNIEnv *env, jclass cls, jlong deadline, jlongArray trace) {
    if (timer_fd < 0 || deadline <= 0) return JNI_FALSE;
    jlong times[2] = { (jlong)now_ns(), 0 };
    int ok = 1;
    if (deadline > times[0]) {
        // 绝对内核截止点。Java 被抢占后迟入 JNI 时不再睡一遍原来的相对时长。
        if (deadline - times[0] > 20000000) deadline = times[0] + 20000000;
        int64_t ticks = (int64_t)((__uint128_t)deadline * scale.denom / scale.numer);
        struct kevent change, fired;
        EV_SET(&change, 1, EVFILT_TIMER, EV_ONESHOT | EV_ADD,
               NOTE_MACHTIME | NOTE_ABSOLUTE | NOTE_CRITICAL, ticks, NULL);
        struct timespec bound = {0, deadline - times[0] + 1000000};
        int count = kevent(timer_fd, &change, 1, &fired, 1, &bound);
        ok = count < 0 ? errno == EINTR : count == 0 || !(fired.flags & EV_ERROR);
    }
    times[1] = (jlong)now_ns();
    // 等待期间不钉住 Java 堆。记录内核调用返回，之后回到 Java 另取恢复时点。
    (*env)->SetLongArrayRegion(env, trace, 0, 2, times);
    return ok;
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
