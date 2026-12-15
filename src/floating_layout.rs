//! Persist the horizontal center and vertical travel independently of window cropping.
use crate::display_layout::{Bounds, Display};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Position(pub f64, pub f64);

impl Default for Position {
    fn default() -> Self {
        Self(0.5, 0.04)
    }
}

impl Position {
    pub fn parse(value: &str) -> Option<Self> {
        let (x, y) = value.split_once(',')?;
        let p = Self(x.parse().ok()?, y.parse().ok()?);
        (p.0.is_finite() && p.1.is_finite()).then(|| Self(p.0.clamp(0., 1.), p.1.clamp(0., 1.)))
    }
}

pub fn work_area(display: &Display) -> Bounds {
    let b = display.bounds;
    let w = display.work;
    if w.left >= b.left
        && w.right <= b.right
        && w.top >= b.top
        && w.bottom <= b.bottom
        && w.right > w.left
        && w.bottom > w.top
    {
        w
    } else {
        b
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Layout {
    area: Bounds,
    size: (i32, i32),
    travel: (i32, i32),
}

impl Layout {
    pub fn new(area: Bounds, size: (f32, f32), scale: f32) -> Self {
        let size = (
            (size.0 * scale).round() as i32,
            (size.1 * scale).round() as i32,
        );
        let travel = (
            (area.right - area.left - size.0).max(0),
            (area.bottom - area.top - size.1).max(0),
        );
        Self { area, size, travel }
    }

    pub fn origin(self, pos: Position) -> (i32, i32) {
        let center = pos.0 * (self.area.right - self.area.left) as f64;
        let left = (center - self.size.0 as f64 / 2.).round() as i32;
        (
            self.area.left + left.clamp(0, self.travel.0),
            self.area.top + (pos.1 * self.travel.1 as f64).round() as i32,
        )
    }

    pub fn canvas(self, pos: Position, width: f32, gap: f32, scale: f32) -> (i32, i32) {
        let (x, y) = self.origin(pos);
        (
            x - ((width * scale - self.size.0 as f32) / 2.).round() as i32,
            y - (gap * scale).round() as i32,
        )
    }

    pub fn drag(self, point: (i32, i32), grip: (f32, f32), previous: Position) -> Position {
        let mut pos = previous;
        if self.travel.0 > 0 {
            let left = point.0 - self.area.left - (self.size.0 as f32 * grip.0).round() as i32;
            let center = left.clamp(0, self.travel.0) as f64 + self.size.0 as f64 / 2.;
            pos.0 = center / (self.area.right - self.area.left) as f64;
        }
        if self.travel.1 > 0 {
            let top = point.1 - self.area.top - (self.size.1 as f32 * grip.1).round() as i32;
            pos.1 = (top as f64 / self.travel.1 as f64).clamp(0., 1.);
        }
        pos
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mixed_dpi_grip_and_roundtrip() {
        for (left, top, scale) in [
            (0, 48, 1.5),
            (3840, -534, 1.75),
            (6000, 3286, 3.),
            (-1920, -120, 1.),
        ] {
            let area = Bounds {
                left,
                top,
                right: left + 1800,
                bottom: top + 1024,
            };
            let layout = Layout::new(area, (200., 30.), scale);
            let point = (left + 788, top + 501);
            let p = layout.drag(point, (0.25, 0.), Position::default());
            let saved = Position::parse(&format!("{},{}", p.0, p.1)).unwrap();
            assert_eq!(
                layout.origin(saved),
                (point.0 - (50. * scale).round() as i32, point.1)
            );
            assert_eq!(
                layout.canvas(p, 640., 6., scale).1,
                point.1 - (6. * scale).round() as i32
            );
        }
    }

    #[test]
    fn corners_and_zero_travel() {
        let b = Bounds {
            left: -900,
            top: 60,
            right: -100,
            bottom: 700,
        };
        let l = Layout::new(b, (200., 30.), 2.);
        for (x, final_x) in [(-901, -900), (0, -500)] {
            for (y, final_y) in [(0, 60), (800, 640)] {
                assert_eq!(
                    l.origin(l.drag((x, y), (0., 0.), Position::default())),
                    (final_x, final_y)
                );
            }
        }
        let tiny = Layout::new(b, (800., 900.), 1.);
        let old = Position(0.2, 0.9);
        assert_eq!(tiny.drag((99, 99), (0., 0.), old), old);
        assert_eq!(tiny.origin(old), (-900, 60));
    }

    #[test]
    fn changing_resident_width_keeps_center() {
        let area = Bounds {
            left: 6000,
            top: 3286,
            right: 9840,
            bottom: 5446,
        };
        let wide = Layout::new(area, (225., 30.), 3.);
        let narrow = Layout::new(area, (175., 30.), 3.);
        let saved = wide.drag((7613, 4085), (0.5, 0.5), Position::default());
        assert_eq!(
            wide.canvas(saved, 640., 6., 3.),
            narrow.canvas(saved, 640., 6., 3.)
        );
    }

    #[test]
    fn corrupt_values() {
        assert_eq!(Position::parse("NaN,0"), None);
        assert_eq!(Position::parse("0,inf"), None);
        assert_eq!(Position::parse("1"), None);
        assert_eq!(Position::parse("-4,3"), Some(Position(0., 1.)));
    }
}
