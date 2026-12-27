package id.soalku.bimbingan;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Bounded reconciliation for students who never return after a deadline. */
@Component
@EnableScheduling
@ConditionalOnProperty(name="soalku.cbt.expiry-job-enabled",havingValue="true",matchIfMissing=true)
class TimedCbtExpiryJob {
    private static final Logger log=LoggerFactory.getLogger(TimedCbtExpiryJob.class);
    private final TimedCbtService sessions;
    TimedCbtExpiryJob(TimedCbtService sessions){this.sessions=sessions;}
    @Scheduled(fixedDelayString="${soalku.cbt.expiry-delay-ms:60000}",initialDelayString="${soalku.cbt.expiry-delay-ms:60000}")
    void reconcile(){
        for(long owner:sessions.expiredOwners()) {
            try{sessions.active(owner);}catch(org.springframework.dao.DataAccessException|org.springframework.transaction.TransactionException e){
                log.atWarn().addKeyValue("event","cbt.expiry_retry").addKeyValue("owner",owner).addKeyValue("error_type",e.getClass().getSimpleName()).log("CBT expiry will retry");
            }
        }
    }
}
