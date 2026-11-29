package com.shoefactory.assistant.service.report;

import com.shoefactory.assistant.service.report.DeliveryReportSendLog.Status;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import org.eclipse.angus.mail.util.MailConnectException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.mail.MailAuthenticationException;
import org.springframework.mail.MailSendException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.ZoneId;

@Service
@ConditionalOnProperty(prefix = "app.delivery-report", name = "enabled", havingValue = "true")
public class DeliveryReportService {
    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    private static final Logger log = LoggerFactory.getLogger(DeliveryReportService.class);
    private static final int MAX_SEND_ATTEMPTS = 3;

    private final DeliveryReportData data;
    private final DeliveryReportRenderer renderer;
    private final DeliveryReportMail mail;
    private final DeliveryReportSendLog sendLog;
    private final long retryDelayMillis;

    DeliveryReportService(DeliveryReportData data, DeliveryReportRenderer renderer,
                          DeliveryReportMail mail, DeliveryReportSendLog sendLog,
                          @Value("${app.delivery-report.retry-delay-ms:30000}") long retryDelayMillis) {
        if (retryDelayMillis < 0) {
            throw new IllegalArgumentException("邮件重试间隔不能小于零");
        }
        this.data = data;
        this.renderer = renderer;
        this.mail = mail;
        this.sendLog = sendLog;
        this.retryDelayMillis = retryDelayMillis;
    }

    @Scheduled(cron = "${app.delivery-report.cron}", zone = "Asia/Shanghai")
    public void sendScheduledReport() {
        sendToday(false);
    }

    public SendResult sendToday(boolean test) {
        LocalDate date = LocalDate.now(ZONE);
        mail.validateConfiguration();
        if (!test) {
            Status status = sendLog.claim(date);
            if (status != Status.CLAIMED) {
                return new SendResult(date, status == Status.SENT ? "ALREADY_SENT" : status.name(), false);
            }
        }

        MimeMessage message;
        try {
            var snapshot = data.load(date);
            var share = snapshot.forSharing();
            message = mail.prepare(snapshot, share, renderer.render(share), test);
        } catch (RuntimeException | MessagingException ex) {
            recordFailure(date, test, Status.FAILED, ex);
            throw new IllegalStateException("货期日报生成失败，可重试", ex);
        }

        sendMail(message, date, test);
        if (!test) {
            sendLog.finish(date, Status.SENT);
        }
        log.info("货期日报邮件已交给 SMTP，日期 {}，试发 {}", date, test);
        return new SendResult(date, "SENT", test);
    }

    private void sendMail(MimeMessage message, LocalDate date, boolean test) {
        for (int attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt++) {
            try {
                mail.send(message);
                return;
            } catch (MailAuthenticationException ex) {
                recordFailure(date, test, Status.FAILED, ex);
                throw new IllegalStateException("QQ 邮箱认证失败，请检查发件账号和授权码", ex);
            } catch (RuntimeException ex) {
                // JavaMailSenderImpl records this exact message and cause when connecting fails,
                // before calling Transport.sendMessage. Later SMTP failures remain ambiguous.
                boolean notSubmitted = ex instanceof MailSendException sendFailure
                        && sendFailure.getCause() instanceof MailConnectException
                        && sendFailure.getFailedMessages().size() == 1
                        && sendFailure.getFailedMessages().get(message) == sendFailure.getCause();
                if (!notSubmitted) {
                    recordFailure(date, test, Status.UNKNOWN, ex);
                    throw new IllegalStateException("邮件发送结果未知，请核对 QQ 收件箱", ex);
                }
                if (attempt == MAX_SEND_ATTEMPTS) {
                    recordFailure(date, test, Status.FAILED, ex);
                    throw new IllegalStateException("连接邮件服务器失败，已尝试 3 次，可重试", ex);
                }
                log.warn("货期日报 {} 尚未连接邮件服务器，第 {}/{} 次失败，{} 毫秒后重试",
                        date, attempt, MAX_SEND_ATTEMPTS, retryDelayMillis, ex);
                try {
                    Thread.sleep(retryDelayMillis);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    recordFailure(date, test, Status.FAILED, interrupted);
                    throw new IllegalStateException("邮件连接重试已中断，可重试", interrupted);
                }
            }
        }
    }

    private void recordFailure(LocalDate date, boolean test, Status status, Exception original) {
        if (!test) {
            try {
                sendLog.finish(date, status);
            } catch (RuntimeException updateFailure) {
                original.addSuppressed(updateFailure);
            }
        }
    }

    public record SendResult(LocalDate reportDate, String status, boolean test) {}
}
