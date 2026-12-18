//! The landing check at the turntable: which starts arm it and which exits
//! from the side end it.
//!
//! The landing module's own tests pin the verdicts and the step table on bare
//! instants; these run whole starts on the [`Rig`] and its fake clock.

use super::*;
use crate::ports::PortErrorKind;

/// Twelve three-minute tracks: side A holds the first six, 18 minutes.
fn double_album() -> Album {
    album(&[3; 12])
}

/// Side A of that album, cued at `track` and dropped at the start of the clock.
fn dropped(track: usize) -> Rig {
    let mut rig = Rig::loaded(double_album());
    rig.send(Command::SelectTrack(track)).unwrap();
    rig.drop_needle(None);
    rig
}

#[test]
fn a_drop_and_a_resume_arm_a_landing_and_nothing_else_does() {
    let mut rig = Rig::new(double_album());
    assert!(!rig.deck.landing_pending(), "idle");

    let plan = pack(&rig.album.tracks, PackingPolicy::default());
    let load = Command::Load {
        album: rig.album.clone(),
        plan,
    };
    rig.send(load).unwrap();
    rig.send(Command::SelectTrack(4)).unwrap();
    assert!(!rig.deck.landing_pending(), "cued");

    rig.drop_needle(None);
    assert!(rig.deck.landing_pending(), "dropped");

    rig.send(Command::LiftNeedle).unwrap();
    assert!(!rig.deck.landing_pending(), "lifted");

    rig.drop_needle(None);
    assert!(rig.deck.landing_pending(), "resumed");
}

#[test]
fn leaving_the_side_ends_the_landing() {
    type Leave = fn(&mut Rig);
    let cases: [(&str, Leave); 6] = [
        ("lift", |rig| {
            rig.send(Command::LiftNeedle).unwrap();
        }),
        ("eject", |rig| {
            rig.send(Command::Eject).unwrap();
        }),
        ("paused in Spotify", |rig| {
            rig.advance(secs(3));
            rig.see(Observation::Snapshot(Some(snap(4, 3_000, false))));
        }),
        ("no device", |rig| {
            rig.advance(secs(3));
            rig.see(Observation::Snapshot(None));
        }),
        ("failed start", |rig| {
            rig.see(Observation::PlayFailed(PortErrorKind::Network));
        }),
        ("runout", |rig| {
            rig.run_while_playing();
        }),
    ];
    for (name, leave) in cases {
        let mut rig = dropped(4);
        assert!(rig.deck.landing_pending(), "{name}: armed");

        leave(&mut rig);

        assert!(!matches!(rig.deck.state(), State::Playing { .. }), "{name}");
        assert!(!rig.deck.landing_pending(), "{name}");
    }
}
