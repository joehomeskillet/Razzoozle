use super::socket_role::{release, role_of, try_claim, VerifiedRole};
use std::sync::{Arc, Barrier};
use std::thread;

/// Same socket cannot hold two different roles at once.
#[test]
fn exclusivity_same_socket_cannot_hold_two_roles() {
    let sid = "role-test-exclusivity-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    assert!(try_claim(sid, VerifiedRole::Manager).is_ok());
    assert_eq!(
        try_claim(sid, VerifiedRole::Player),
        Err(VerifiedRole::Manager)
    );
    release(sid);
}

/// Refused switch Player -> Manager on the same socket.
#[test]
fn refused_switch_player_to_manager() {
    let sid = "role-test-switch-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    assert!(try_claim(sid, VerifiedRole::Player).is_ok());
    assert_eq!(
        try_claim(sid, VerifiedRole::Manager),
        Err(VerifiedRole::Player)
    );
    release(sid);
}

/// Claiming the same role twice on the same socket is idempotent.
#[test]
fn idempotent_same_role_claim() {
    let sid = "role-test-idempotent-cccccccc-cccc-cccc-cccc-cccccccccccc";
    assert!(try_claim(sid, VerifiedRole::Display).is_ok());
    assert!(try_claim(sid, VerifiedRole::Display).is_ok());
    release(sid);
}

/// After a failed claim, the original role remains bound.
#[test]
fn rollback_after_conflict_keeps_original_role() {
    let sid = "role-test-rollback-dddddddd-dddd-dddd-dddd-dddddddddddd";
    assert!(try_claim(sid, VerifiedRole::Manager).is_ok());
    assert_eq!(
        try_claim(sid, VerifiedRole::Player),
        Err(VerifiedRole::Manager)
    );
    // Original role still bound: re-claim with original role is Ok.
    assert!(try_claim(sid, VerifiedRole::Manager).is_ok());
    // And a different role is still refused.
    assert_eq!(
        try_claim(sid, VerifiedRole::Display),
        Err(VerifiedRole::Manager)
    );
    release(sid);
}

/// release() twice is safe; a later claim may take any role.
#[test]
fn release_is_idempotent() {
    let sid = "role-test-release-eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";
    assert!(try_claim(sid, VerifiedRole::Player).is_ok());
    release(sid);
    release(sid);
    assert!(try_claim(sid, VerifiedRole::Manager).is_ok());
    release(sid);
}

/// release() on an unknown socket is a no-op (no panic).
#[test]
fn release_unknown_socket_is_noop() {
    let sid = "role-test-unknown-ffffffff-ffff-ffff-ffff-ffffffffffff";
    release(sid);
    release(sid);
}

/// Two different socket_ids may hold different roles concurrently (Decision 1).
#[test]
fn multi_socket_may_hold_different_roles() {
    let sid_a = "role-test-multisocket-a-11111111-1111-1111-1111-111111111111";
    let sid_b = "role-test-multisocket-b-22222222-2222-2222-2222-222222222222";
    assert!(try_claim(sid_a, VerifiedRole::Manager).is_ok());
    assert!(try_claim(sid_b, VerifiedRole::Player).is_ok());
    release(sid_a);
    release(sid_b);
}

/// Race condition test: two threads claiming different roles on the same socket
/// must atomically exclude — exactly one wins, the other gets Err.
#[test]
fn concurrent_claim_different_roles_atomicity() {
    let sid = "role-test-concurrent-99999999-9999-9999-9999-999999999999";
    release(sid); // Clean slate

    let barrier = Arc::new(Barrier::new(2));
    let mut handles = vec![];

    // Thread 1: claim Manager
    {
        let barrier_clone = Arc::clone(&barrier);
        let sid_clone = sid.to_string();
        let h1 = thread::spawn(move || {
            barrier_clone.wait(); // Synchronize at the gate
            try_claim(&sid_clone, VerifiedRole::Manager)
        });
        handles.push(h1);
    }

    // Thread 2: claim Player
    {
        let barrier_clone = Arc::clone(&barrier);
        let sid_clone = sid.to_string();
        let h2 = thread::spawn(move || {
            barrier_clone.wait(); // Synchronize at the gate
            try_claim(&sid_clone, VerifiedRole::Player)
        });
        handles.push(h2);
    }

    // Collect both results
    let r1 = handles.remove(0).join().unwrap();
    let r2 = handles.remove(0).join().unwrap();

    // Exactly one must succeed, the other must fail
    let outcomes = (r1, r2);
    match outcomes {
        (Ok(()), Err(VerifiedRole::Manager)) => {
            // Player lost, Manager won
            assert_eq!(role_of(sid), Some(VerifiedRole::Manager));
        }
        (Err(VerifiedRole::Player), Ok(())) => {
            // Manager lost, Player won
            assert_eq!(role_of(sid), Some(VerifiedRole::Player));
        }
        _ => panic!(
            "Race condition violated: both must not succeed. Got: {:?}, {:?}",
            r1, r2
        ),
    }

    release(sid);
}

/// WP #445: Socket with Player role cannot claim Manager role (game:create conflict).
/// Simulates scenario where a socket tries to become both Player and Manager.
#[test]
fn wp445_socket_with_player_cannot_claim_manager() {
    let sid = "role-test-wp445-player-manager-44444444-4444-4444-4444";

    // Socket first joins as Player (e.g., on another tab or earlier connection)
    assert!(try_claim(sid, VerifiedRole::Player).is_ok());
    assert_eq!(role_of(sid), Some(VerifiedRole::Player));

    // Later, same socket tries to create a game (game:create → Manager role)
    // Should fail with role conflict
    assert_eq!(
        try_claim(sid, VerifiedRole::Manager),
        Err(VerifiedRole::Player)
    );

    // Player role should remain bound
    assert_eq!(role_of(sid), Some(VerifiedRole::Player));

    release(sid);
}

/// WP #445: Socket with Display role cannot claim Manager role (security audit).
/// Ensures that Display kiosks cannot escalate to Manager.
#[test]
fn wp445_socket_with_display_cannot_claim_manager() {
    let sid = "role-test-wp445-display-manager-55555555-5555-5555-5555";

    // Socket first pairs as Display
    assert!(try_claim(sid, VerifiedRole::Display).is_ok());
    assert_eq!(role_of(sid), Some(VerifiedRole::Display));

    // Later, same socket tries to claim Manager role
    // Should fail with role conflict
    assert_eq!(
        try_claim(sid, VerifiedRole::Manager),
        Err(VerifiedRole::Display)
    );

    // Display role should remain bound
    assert_eq!(role_of(sid), Some(VerifiedRole::Display));

    release(sid);
}
