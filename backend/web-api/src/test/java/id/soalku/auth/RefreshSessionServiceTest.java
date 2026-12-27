package id.soalku.auth;

import id.soalku.core.Role;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Exercises the real rotation service with a fixture SQL row; real PostgreSQL is covered by AuthIT. */
class RefreshSessionServiceTest {
    private static final Instant START = Instant.parse("2026-12-27T01:00:00Z");
    private final Clock clock = mock(Clock.class);
    private final JwtService jwt = mock(JwtService.class);
    private final FixtureJdbc jdbc = new FixtureJdbc();
    private final RefreshSessionService service = new RefreshSessionService(jdbc,jwt,clock,new SecretKeySpec(new byte[32],"HmacSHA256"));

    @Test void createsDigestRotatesOnlyOnceDuringRetryGraceAndRejectsStaleSecret() throws Exception {
        when(clock.instant()).thenReturn(START);
        when(jwt.issue(eq(7L),eq(Role.SISWA),eq(0L),any(UUID.class))).thenReturn(new TokenResponse("fixture-jwt","Bearer",900));
        var initial = service.create(7L,Role.SISWA,0L,null);
        UUID sid = RefreshSessionService.parse(initial.refresh());
        assertNotNull(sid);
        assertEquals(sid,jdbc.id);
        assertEquals(RefreshSessionService.digest(initial.refresh()),jdbc.digest);
        assertNotEquals(initial.refresh(),jdbc.digest);
        assertEquals(43200,initial.maxAge());
        when(clock.instant()).thenReturn(START.plusSeconds(900));
        var successor = service.refresh(initial.refresh());
        assertNotEquals(initial.refresh(),successor.refresh());
        assertEquals(sid,RefreshSessionService.parse(successor.refresh()));
        assertEquals(RefreshSessionService.digest(successor.refresh()),jdbc.digest);
        assertEquals(1,jdbc.rotations);
        when(clock.instant()).thenReturn(START.plusSeconds(901));
        assertEquals(successor.refresh(),service.refresh(initial.refresh()).refresh());
        assertEquals(successor.refresh(),service.refresh(successor.refresh()).refresh());
        assertEquals(1,jdbc.rotations);
        when(clock.instant()).thenReturn(START.plusSeconds(991));
        assertEquals(401,assertThrows(AuthFailure.class,()->service.refresh(initial.refresh())).status().value());
        var second=service.refresh(successor.refresh());
        assertNotEquals(successor.refresh(),second.refresh());
        service.revoke(second.refresh());
        assertNotNull(jdbc.revoked);
        assertEquals(401,assertThrows(AuthFailure.class,()->service.refresh(second.refresh())).status().value());
        verify(jwt,atLeastOnce()).issue(7L,Role.SISWA,0L,sid);
    }

    @Test void cannotRenewAfterAccountVersionChangeOrSessionExpiry() {
        when(clock.instant()).thenReturn(START);
        var initial=service.create(7L,Role.SISWA,0L,null);
        jdbc.currentVersion=1;
        assertThrows(AuthFailure.class,()->service.refresh(initial.refresh()));
        jdbc.currentVersion=0;
        when(clock.instant()).thenReturn(START.plus(RefreshSessionService.IDLE));
        assertThrows(AuthFailure.class,()->service.refresh(initial.refresh()));
        assertEquals(0,jdbc.rotations);
    }

    private static final class FixtureJdbc extends JdbcTemplate {
        UUID id; String digest,previous; Timestamp rotated,expires,absolute,revoked; long currentVersion; int rotations;
        @Override public int update(String sql,Object... args) {
            if(sql.startsWith("INSERT INTO sesi_autentikasi")) {
                id=(UUID)args[0];digest=(String)args[4];expires=(Timestamp)args[6];absolute=(Timestamp)args[7];
            } else if(sql.startsWith("UPDATE sesi_autentikasi SET previous_digest")) {
                previous=digest;digest=(String)args[0];rotated=(Timestamp)args[1];expires=(Timestamp)args[2];rotations++;
            } else if(sql.startsWith("UPDATE sesi_autentikasi SET revoked_at")) {
                revoked=(Timestamp)args[0];
            } else if(!sql.startsWith("DELETE FROM sesi_autentikasi")) fail("Unexpected fixture SQL: "+sql);
            return 1;
        }
        @Override public <T> List<T> query(String sql,RowMapper<T> mapper,Object... args) {
            if(id==null||!id.equals(args[0]))return List.of();
            try {
                ResultSet row=mock(ResultSet.class);
                when(row.getLong(1)).thenReturn(7L);when(row.getString(2)).thenReturn("SISWA");when(row.getLong(3)).thenReturn(0L);
                when(row.getString(4)).thenReturn(digest);when(row.getString(5)).thenReturn(previous);when(row.getTimestamp(6)).thenReturn(rotated);
                when(row.getTimestamp(7)).thenReturn(expires);when(row.getTimestamp(8)).thenReturn(absolute);when(row.getTimestamp(9)).thenReturn(revoked);
                when(row.getString(10)).thenReturn("SISWA");when(row.getLong(11)).thenReturn(currentVersion);
                return List.of(mapper.mapRow(row,0));
            } catch(SQLException e){throw new AssertionError(e);}
        }
    }
}
