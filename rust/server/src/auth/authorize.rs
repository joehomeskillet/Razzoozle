//! Centralized Principal × Action × Resource authorization (WP-1: ADR #862).
//!
//! Implements the least-privilege matrix from ADR §4: Principal × Action × Resource × Scope.
//! Deny-by-default: no authorization without explicit policy match.

use crate::db::types::QuizVisibility;

/// Principal role enumeration (from ADR §3).
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Principal {
    PlatformAdmin,
    OrganizationAdmin,
    Teacher,
    CoTeacher,
    Student,
    Guardian,
    Anonymous,
}

impl Principal {
    pub fn from_role_string(role: &str) -> Self {
        match role.to_lowercase().as_str() {
            "admin" => Principal::PlatformAdmin,
            "organization_admin" => Principal::OrganizationAdmin,
            "teacher" => Principal::Teacher,
            "co_teacher" => Principal::CoTeacher,
            "student" => Principal::Student,
            "guardian" => Principal::Guardian,
            _ => Principal::Anonymous,
        }
    }
}

/// Quiz-specific actions (ADR §4.1).
/// `Study` is the only variant wired into an HTTP handler so far (WP-2b:
/// GET /api/quizzes/:id/study). The others are exercised by the test matrix
/// below but await the remaining WP-2b endpoint (GET /api/quizzes listing +
/// manage/assign/share/create paths) before production code constructs them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QuizAction {
    #[cfg_attr(not(test), allow(dead_code))]
    Read,
    #[cfg_attr(not(test), allow(dead_code))]
    Manage,
    #[cfg_attr(not(test), allow(dead_code))]
    Share,
    #[cfg_attr(not(test), allow(dead_code))]
    Assign,
    Study,
    #[cfg_attr(not(test), allow(dead_code))]
    Create,
}

/// Assignment-specific actions (ADR §4.2).
/// Phase 3 (WP-3b) verdrahtet Assignment-Pfade.
#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AssignmentAction {
    Create,
    Manage,
    AttemptReserve,
    Submit,
    ReadResults,
    ReadResultsOwn,
}

/// Results-specific actions (ADR §4.3).
/// Phase 4 (WP-4) verdrahtet Results-Pfade.
#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResultsAction {
    Export,
    Read,
}

/// Audit-specific actions (ADR §4.3).
/// Phase 4 (WP-4) verdrahtet Audit-Pfade.
#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuditAction {
    Read,
}

/// Authorization action enum.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Quiz(QuizAction),
    /// Phase 3 (WP-3b+3c) verdrahtet Assignment-Pfade.
    #[cfg_attr(not(test), allow(dead_code))]
    Assignment(AssignmentAction),
    /// Phase 4 (WP-4) verdrahtet Results-Pfade.
    #[cfg_attr(not(test), allow(dead_code))]
    Results(ResultsAction),
    /// Phase 4 (WP-4) verdrahtet Audit-Pfade.
    #[cfg_attr(not(test), allow(dead_code))]
    Audit(AuditAction),
}

/// Resource representation for authorization checks (ADR §4, simplified).
/// Only fields necessary for policy decision; DB rows are fetched separately.
#[derive(Debug, Clone)]
pub struct Resource {
    pub resource_type: ResourceType,
    pub owner_user_id: Option<i64>,
    pub organization_id: Option<i64>,
    pub visibility: Option<QuizVisibility>, // Quiz only; other resource types leave this `None`.
    pub class_id: Option<i64>,
    pub student_id: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ResourceType {
    Quiz,
    /// Phase 3 (WP-3b+3c) verdrahtet Assignment-Pfade.
    #[cfg_attr(not(test), allow(dead_code))]
    Assignment,
    /// Phase 4 (WP-4) verdrahtet Results-Pfade.
    #[cfg_attr(not(test), allow(dead_code))]
    Results,
    /// Phase 4 (WP-4) verdrahtet Audit-Pfade.
    #[cfg_attr(not(test), allow(dead_code))]
    Audit,
}

/// Authorization context: principal + scope (ADR §6.1).
#[derive(Debug, Clone)]
pub struct AuthContext {
    pub actor_id: i64,
    pub actor_role: String, // Role string; converted to Principal via from_role_string
    pub organization_id: Option<i64>,
    pub class_id: Option<i64>,
    pub student_id: Option<i64>,
}

/// Authorization decision (ADR §6, Fail-Closed).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Decision {
    Allow,
    DenyReason(String),
}

impl Decision {
    /// Convenience assertion helper for the test matrix; production call sites
    /// (e.g. `handle_get_quiz_study`) pattern-match `Decision` directly instead.
    #[cfg_attr(not(test), allow(dead_code))]
    pub fn is_allow(&self) -> bool {
        matches!(self, Decision::Allow)
    }

    /// See [`Decision::is_allow`].
    #[cfg_attr(not(test), allow(dead_code))]
    pub fn is_deny(&self) -> bool {
        matches!(self, Decision::DenyReason(_))
    }
}

/// Central authorization function implementing the Principal × Action × Resource matrix (ADR §6.2).
/// Deny-by-default: all authorizations must match the explicit matrix.
pub fn authorize(ctx: &AuthContext, action: &Action, resource: &Resource) -> Decision {
    let principal = Principal::from_role_string(&ctx.actor_role);

    match resource.resource_type {
        ResourceType::Quiz => authorize_quiz(&principal, action, ctx, resource),
        ResourceType::Assignment => authorize_assignment(&principal, action, ctx, resource),
        ResourceType::Results => authorize_results(&principal, action, ctx, resource),
        ResourceType::Audit => authorize_audit(&principal, action, ctx),
    }
}

fn authorize_quiz(
    principal: &Principal,
    action: &Action,
    ctx: &AuthContext,
    resource: &Resource,
) -> Decision {
    let quiz_action = match action {
        Action::Quiz(qa) => qa,
        _ => return Decision::DenyReason("Wrong action type for Quiz".to_string()),
    };

    match (principal, quiz_action) {
        (Principal::PlatformAdmin, _) => Decision::Allow,

        (
            Principal::OrganizationAdmin,
            QuizAction::Read | QuizAction::Manage | QuizAction::Share,
        ) => {
            if let (Some(org_ctx), Some(org_res)) = (ctx.organization_id, resource.organization_id)
            {
                if org_ctx == org_res {
                    Decision::Allow
                } else {
                    Decision::DenyReason("Quiz belongs to different organization".to_string())
                }
            } else {
                Decision::DenyReason("Missing organization_id in context or resource".to_string())
            }
        }

        (Principal::Teacher, QuizAction::Create) => {
            if ctx.organization_id.is_some() {
                Decision::Allow
            } else {
                Decision::DenyReason("Teacher must have organization_id to create Quiz".to_string())
            }
        }

        (Principal::Teacher, QuizAction::Manage | QuizAction::Share) => {
            if let (Some(owner_id), Some(actor_id)) = (resource.owner_user_id, Some(ctx.actor_id)) {
                if owner_id == actor_id {
                    Decision::Allow
                } else {
                    Decision::DenyReason("Teacher can only manage own quizzes".to_string())
                }
            } else {
                Decision::DenyReason("Cannot determine quiz ownership".to_string())
            }
        }

        (Principal::Teacher, QuizAction::Assign) => {
            if let (Some(org_ctx), Some(org_res)) = (ctx.organization_id, resource.organization_id)
            {
                if org_ctx == org_res {
                    Decision::Allow
                } else {
                    Decision::DenyReason(
                        "Can only assign quizzes from same organization".to_string(),
                    )
                }
            } else {
                Decision::DenyReason("Missing organization_id for quiz assignment".to_string())
            }
        }

        (Principal::CoTeacher, QuizAction::Read | QuizAction::Study) => {
            if let (Some(class_ctx), Some(class_res)) = (ctx.class_id, resource.class_id) {
                if class_ctx == class_res {
                    Decision::Allow
                } else {
                    Decision::DenyReason("CoTeacher only has access to assigned class".to_string())
                }
            } else {
                Decision::DenyReason("Missing class_id for CoTeacher quiz access".to_string())
            }
        }

        (Principal::Student, QuizAction::Read | QuizAction::Study) => {
            if let (Some(class_ctx), Some(class_res)) = (ctx.class_id, resource.class_id) {
                if class_ctx == class_res {
                    Decision::Allow
                } else {
                    Decision::DenyReason("Student only has access to assigned class".to_string())
                }
            } else {
                Decision::DenyReason("Missing class_id for student quiz access".to_string())
            }
        }

        (Principal::Anonymous, QuizAction::Read | QuizAction::Study) => {
            if let Some(visibility) = &resource.visibility {
                if *visibility == QuizVisibility::Public {
                    Decision::Allow
                } else {
                    Decision::DenyReason(format!(
                        "Quiz not publicly visible (visibility: {})",
                        visibility.as_str()
                    ))
                }
            } else {
                Decision::DenyReason("Cannot determine quiz visibility".to_string())
            }
        }

        _ => Decision::DenyReason(format!(
            "Principal {:?} not authorized for Quiz::{:?}",
            principal, quiz_action
        )),
    }
}

/// Phase 3 (WP-3b+3c) verdrahtet Assignment-Pfade.
#[cfg_attr(not(test), allow(dead_code))]
fn authorize_assignment(
    principal: &Principal,
    action: &Action,
    ctx: &AuthContext,
    resource: &Resource,
) -> Decision {
    let assignment_action = match action {
        Action::Assignment(aa) => aa,
        _ => return Decision::DenyReason("Wrong action type for Assignment".to_string()),
    };

    match (principal, assignment_action) {
        (Principal::PlatformAdmin, _) => Decision::Allow,

        (Principal::Teacher, AssignmentAction::Create) => {
            if ctx.organization_id.is_some() {
                Decision::Allow
            } else {
                Decision::DenyReason(
                    "Teacher must have organization_id to create Assignment".to_string(),
                )
            }
        }

        (Principal::Teacher, AssignmentAction::Manage) => {
            if let (Some(owner_id), Some(actor_id)) = (resource.owner_user_id, Some(ctx.actor_id)) {
                if owner_id == actor_id {
                    Decision::Allow
                } else {
                    Decision::DenyReason("Teacher can only manage own assignments".to_string())
                }
            } else {
                Decision::DenyReason("Cannot determine assignment ownership".to_string())
            }
        }

        (Principal::Student, AssignmentAction::AttemptReserve) => {
            if let (Some(class_ctx), Some(class_res)) = (ctx.class_id, resource.class_id) {
                if class_ctx == class_res {
                    Decision::Allow
                } else {
                    Decision::DenyReason(
                        "Student only in assigned class can reserve attempts".to_string(),
                    )
                }
            } else {
                Decision::DenyReason("Missing class_id for student attempt reservation".to_string())
            }
        }

        (Principal::Student, AssignmentAction::Submit) => {
            if ctx.student_id.is_some() {
                Decision::Allow
            } else {
                Decision::DenyReason(
                    "Student must have student_id to submit assignment".to_string(),
                )
            }
        }

        (Principal::OrganizationAdmin, AssignmentAction::ReadResults) => {
            if let (Some(org_ctx), Some(org_res)) = (ctx.organization_id, resource.organization_id)
            {
                if org_ctx == org_res {
                    Decision::Allow
                } else {
                    Decision::DenyReason(
                        "OrganizationAdmin can only read results from own organization".to_string(),
                    )
                }
            } else {
                Decision::DenyReason("Missing organization_id for results access".to_string())
            }
        }

        (Principal::Teacher, AssignmentAction::ReadResultsOwn) => {
            if let (Some(owner_id), Some(actor_id)) = (resource.owner_user_id, Some(ctx.actor_id)) {
                if owner_id == actor_id {
                    Decision::Allow
                } else {
                    Decision::DenyReason(
                        "Teacher can only read results from own assignments".to_string(),
                    )
                }
            } else {
                Decision::DenyReason(
                    "Cannot determine assignment ownership for results".to_string(),
                )
            }
        }

        (Principal::Student, AssignmentAction::ReadResultsOwn) => {
            if let (Some(student_ctx), Some(student_res)) = (ctx.student_id, resource.student_id) {
                if student_ctx == student_res {
                    Decision::Allow
                } else {
                    Decision::DenyReason("Student can only read own results".to_string())
                }
            } else {
                Decision::DenyReason("Missing student_id for student results access".to_string())
            }
        }

        _ => Decision::DenyReason(format!(
            "Principal {:?} not authorized for Assignment::{:?}",
            principal, assignment_action
        )),
    }
}

/// Phase 4 (WP-4) verdrahtet Results-Pfade.
#[cfg_attr(not(test), allow(dead_code))]
fn authorize_results(
    principal: &Principal,
    action: &Action,
    ctx: &AuthContext,
    resource: &Resource,
) -> Decision {
    let results_action = match action {
        Action::Results(ra) => ra,
        _ => return Decision::DenyReason("Wrong action type for Results".to_string()),
    };

    match (principal, results_action) {
        (Principal::PlatformAdmin, _) => Decision::Allow,

        (Principal::OrganizationAdmin, ResultsAction::Export | ResultsAction::Read) => {
            if let (Some(org_ctx), Some(org_res)) = (ctx.organization_id, resource.organization_id)
            {
                if org_ctx == org_res {
                    Decision::Allow
                } else {
                    Decision::DenyReason(
                        "OrganizationAdmin can only access results from own organization"
                            .to_string(),
                    )
                }
            } else {
                Decision::DenyReason("Missing organization_id for results access".to_string())
            }
        }

        (Principal::Teacher, ResultsAction::Read) => {
            if ctx.class_id.is_some() {
                Decision::Allow
            } else {
                Decision::DenyReason("Teacher must have class_id to read results".to_string())
            }
        }

        (Principal::Student, ResultsAction::Read) => {
            if let (Some(student_ctx), Some(student_res)) = (ctx.student_id, resource.student_id) {
                if student_ctx == student_res {
                    Decision::Allow
                } else {
                    Decision::DenyReason("Student can only read own results".to_string())
                }
            } else {
                Decision::DenyReason("Missing student_id for student results access".to_string())
            }
        }

        _ => Decision::DenyReason(format!(
            "Principal {:?} not authorized for Results::{:?}",
            principal, results_action
        )),
    }
}

/// Phase 4 (WP-4) verdrahtet Audit-Pfade.
#[cfg_attr(not(test), allow(dead_code))]
fn authorize_audit(principal: &Principal, action: &Action, ctx: &AuthContext) -> Decision {
    let audit_action = match action {
        Action::Audit(aa) => aa,
        _ => return Decision::DenyReason("Wrong action type for Audit".to_string()),
    };

    match (principal, audit_action) {
        (Principal::PlatformAdmin, AuditAction::Read) => Decision::Allow,

        (Principal::OrganizationAdmin, AuditAction::Read) => {
            if ctx.organization_id.is_some() {
                Decision::Allow
            } else {
                Decision::DenyReason(
                    "OrganizationAdmin must have organization_id for audit access".to_string(),
                )
            }
        }

        _ => Decision::DenyReason(format!(
            "Principal {:?} not authorized for Audit::{:?}",
            principal, audit_action
        )),
    }
}
