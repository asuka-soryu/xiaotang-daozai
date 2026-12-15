use super::{App, Env, PILL_GAP};
use crate::display_layout::{drag_target, selected, Display};
use crate::floating_layout::{work_area, Layout, Position};
use eframe::egui;

pub(super) struct Drag {
    start: (i32, i32),
    threshold: f32,
    grip: (f32, f32),
    moving: bool,
    source: String,
    display: String,
    pos: Position,
}

impl App {
    pub fn placement_display(&self) -> &str {
        if !self.settings.floating {
            return &self.settings.display_id;
        }
        self.floating_drag
            .as_ref()
            .map_or(&self.settings.floating_display, |d| &d.display)
    }

    pub fn floating_origin(&self, display: &Display, width: f32, scale: f32) -> Option<(i32, i32)> {
        if !self.settings.floating {
            return None;
        }
        let pos = self
            .floating_drag
            .as_ref()
            .map_or(self.settings.floating_position, |d| d.pos);
        Some(
            Layout::new(work_area(display), self.base_size(), scale)
                .canvas(pos, width, PILL_GAP, scale),
        )
    }

    pub(super) fn start_floating_drag(
        &mut self,
        ctx: &egui::Context,
        env: &Env,
        start: egui::Pos2,
        pill_top: egui::Pos2,
    ) {
        if env.screen_locked || env.fullscreen_hidden {
            return;
        }
        let Some((point, cursor)) = env.desktop_cursor.zip(env.cursor) else {
            return;
        };
        let Some(display) = selected(&self.displays, &self.settings.floating_display) else {
            return;
        };
        let size = self.base_size();
        let delta = start - pill_top;
        let scale = ctx.pixels_per_point();
        let offset = (start - cursor) * scale;
        self.floating_drag = Some(Drag {
            start: (point.0 + offset.x.round() as i32, point.1 + offset.y.round() as i32),
            threshold: 4.0 * scale,
            grip: (
                (0.5 + delta.x / size.0.max(1.)).clamp(0., 1.),
                (delta.y / size.1.max(1.)).clamp(0., 1.),
            ),
            moving: false,
            source: display.id.clone(),
            display: display.id.clone(),
            pos: self.settings.floating_position,
        });
        ctx.request_repaint();
    }

    pub(super) fn update_floating(&mut self, ctx: &egui::Context, env: &Env) {
        let Some(mut drag) = self.floating_drag.take() else {
            return;
        };
        ctx.request_repaint();
        if !self.settings.floating
            || env.screen_locked
            || env.fullscreen_hidden
            || env.cancel_position_drag
            || self.drag_hot
            || self.is_editing()
            || ctx.input(|i| i.key_pressed(egui::Key::Escape))
        {
            return;
        }
        let Some(point) = env.desktop_cursor else {
            return;
        };
        let release = ctx.input(|i| {
            i.events.iter().rev().find_map(|e| match e {
                egui::Event::PointerButton {
                    pos,
                    button: egui::PointerButton::Primary,
                    pressed: false,
                    ..
                } => Some(*pos),
                _ => None,
            })
        });
        let point = if let Some((end, current)) = release.zip(env.cursor) {
            let delta = (end - current) * ctx.pixels_per_point();
            (
                point.0 + delta.x.round() as i32,
                point.1 + delta.y.round() as i32,
            )
        } else {
            point
        };
        if !self.displays.iter().any(|d| d.id == drag.source) {
            return;
        }
        let Some(active) = self.displays.iter().find(|d| d.id == drag.display) else {
            return;
        };
        let distance = (point.0 - drag.start.0)
            .abs()
            .max((point.1 - drag.start.1).abs());
        drag.moving |= distance as f32 >= drag.threshold;
        if drag.moving {
            let zoom = self.settings.island_scale() * ctx.zoom_factor();
            let target = drag_target(&self.displays, active, point, zoom);
            drag.pos = Layout::new(work_area(target), self.base_size(), target.scale(zoom))
                .drag(point, drag.grip, drag.pos);
            drag.display.clone_from(&target.id);
        }
        if env
            .primary_down
            .unwrap_or_else(|| ctx.input(|i| i.pointer.primary_down()))
        {
            self.floating_drag = Some(drag);
        } else if drag.moving {
            self.hover_lock = true;
            self.settings.floating_display = drag.display;
            self.settings.floating_position = drag.pos;
            self.settings.save();
        }
    }
}
