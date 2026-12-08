-- =====================================================================
-- Agile Execution & Scrum Governance System
-- Database: scrum_governance_db
-- MySQL 8 / MariaDB (XAMPP) compatible
-- =====================================================================

CREATE DATABASE IF NOT EXISTS scrum_governance_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE scrum_governance_db;

SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS retrospectives;
DROP TABLE IF EXISTS impediments;
DROP TABLE IF EXISTS wip_overrides;
DROP TABLE IF EXISTS wip_config;
DROP TABLE IF EXISTS status_history;
DROP TABLE IF EXISTS backlog_items;
DROP TABLE IF EXISTS sprints;
DROP TABLE IF EXISTS epics;
DROP TABLE IF EXISTS users;

SET FOREIGN_KEY_CHECKS = 1;

-- ---------------------------------------------------------------------
-- USERS
-- ---------------------------------------------------------------------
CREATE TABLE users (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  name            VARCHAR(120) NOT NULL,
  email           VARCHAR(160) NOT NULL UNIQUE,
  password_hash   VARCHAR(255) NOT NULL,
  role            ENUM('Product Owner', 'Scrum Master', 'Developer') NOT NULL,
  avatar_initials VARCHAR(4) NOT NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- EPICS
-- ---------------------------------------------------------------------
CREATE TABLE epics (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  title       VARCHAR(180) NOT NULL,
  description TEXT NULL,
  status      ENUM('Open', 'In Progress', 'Done') NOT NULL DEFAULT 'Open',
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- SPRINTS
-- committed_points is a snapshot taken when the sprint starts so that
-- velocity, burndown and reliability stay accurate after carryover.
-- ---------------------------------------------------------------------
CREATE TABLE sprints (
  id                INT AUTO_INCREMENT PRIMARY KEY,
  name              VARCHAR(120) NOT NULL,
  goal              TEXT NULL,
  start_date        DATE NOT NULL,
  end_date          DATE NOT NULL,
  capacity_points   INT NOT NULL DEFAULT 0,
  committed_points  INT NOT NULL DEFAULT 0,
  status            ENUM('Planned', 'Active', 'Completed') NOT NULL DEFAULT 'Planned',
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sprints_status (status),
  INDEX idx_sprints_dates (start_date, end_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- BACKLOG ITEMS (Stories + Subtasks)
-- ---------------------------------------------------------------------
CREATE TABLE backlog_items (
  id                  INT AUTO_INCREMENT PRIMARY KEY,
  epic_id             INT NULL,
  sprint_id           INT NULL,
  parent_story_id     INT NULL,
  item_type           ENUM('Story', 'Subtask') NOT NULL DEFAULT 'Story',
  title               VARCHAR(220) NOT NULL,
  description         TEXT NULL,
  acceptance_criteria TEXT NULL,
  story_points        INT NULL,
  priority            ENUM('High', 'Medium', 'Low') NULL,
  status              ENUM('Backlog', 'To Do', 'In Progress', 'Code Review', 'Done') NOT NULL DEFAULT 'Backlog',
  assignee_id         INT NULL,
  carryover_reason    ENUM('Scope Creep', 'Underestimated', 'External Dependency', 'Technical Blocker') NULL,
  backlog_order       INT NOT NULL DEFAULT 0,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_items_epic FOREIGN KEY (epic_id) REFERENCES epics(id) ON DELETE SET NULL,
  CONSTRAINT fk_items_sprint FOREIGN KEY (sprint_id) REFERENCES sprints(id) ON DELETE SET NULL,
  CONSTRAINT fk_items_parent FOREIGN KEY (parent_story_id) REFERENCES backlog_items(id) ON DELETE CASCADE,
  CONSTRAINT fk_items_assignee FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_items_sprint_status (sprint_id, status),
  INDEX idx_items_type (item_type),
  INDEX idx_items_parent (parent_story_id),
  CONSTRAINT chk_story_points CHECK (story_points IS NULL OR story_points >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- STATUS HISTORY (drives burndown + cycle time analytics)
-- ---------------------------------------------------------------------
CREATE TABLE status_history (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  item_id     INT NOT NULL,
  from_status ENUM('Backlog', 'To Do', 'In Progress', 'Code Review', 'Done') NULL,
  to_status   ENUM('Backlog', 'To Do', 'In Progress', 'Code Review', 'Done') NOT NULL,
  changed_by  INT NULL,
  changed_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_history_item FOREIGN KEY (item_id) REFERENCES backlog_items(id) ON DELETE CASCADE,
  CONSTRAINT fk_history_user FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_history_item (item_id, changed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- WIP CONFIGURATION
-- ---------------------------------------------------------------------
CREATE TABLE wip_config (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  column_name VARCHAR(50) NOT NULL UNIQUE,
  max_limit   INT NOT NULL,
  CONSTRAINT chk_wip_limit CHECK (max_limit >= 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- WIP OVERRIDES (Scrum Master audit trail)
-- ---------------------------------------------------------------------
CREATE TABLE wip_overrides (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  sprint_id      INT NOT NULL,
  column_name    VARCHAR(50) NOT NULL,
  overridden_by  INT NOT NULL,
  reason         TEXT NOT NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_override_sprint FOREIGN KEY (sprint_id) REFERENCES sprints(id) ON DELETE CASCADE,
  CONSTRAINT fk_override_user FOREIGN KEY (overridden_by) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_overrides_sprint (sprint_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- IMPEDIMENTS
-- ---------------------------------------------------------------------
CREATE TABLE impediments (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  item_id     INT NULL,
  sprint_id   INT NULL,
  description TEXT NOT NULL,
  severity    ENUM('Low', 'Medium', 'Critical') NOT NULL DEFAULT 'Medium',
  raised_by   INT NOT NULL,
  status      ENUM('Open', 'Resolved') NOT NULL DEFAULT 'Open',
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at DATETIME NULL,
  CONSTRAINT fk_impediment_item FOREIGN KEY (item_id) REFERENCES backlog_items(id) ON DELETE CASCADE,
  CONSTRAINT fk_impediment_sprint FOREIGN KEY (sprint_id) REFERENCES sprints(id) ON DELETE SET NULL,
  CONSTRAINT fk_impediment_user FOREIGN KEY (raised_by) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_impediments_status (status, created_at),
  INDEX idx_impediments_sprint (sprint_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- RETROSPECTIVES
-- ---------------------------------------------------------------------
CREATE TABLE retrospectives (
  id                   INT AUTO_INCREMENT PRIMARY KEY,
  sprint_id            INT NOT NULL,
  category             ENUM('Went Well', 'Needs Improvement', 'Action Item') NOT NULL,
  content              TEXT NOT NULL,
  created_by           INT NOT NULL,
  converted_to_item_id INT NULL,
  created_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_retro_sprint FOREIGN KEY (sprint_id) REFERENCES sprints(id) ON DELETE CASCADE,
  CONSTRAINT fk_retro_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_retro_item FOREIGN KEY (converted_to_item_id) REFERENCES backlog_items(id) ON DELETE SET NULL,
  INDEX idx_retro_sprint (sprint_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- DEFAULT WIP LIMITS
-- ---------------------------------------------------------------------
INSERT INTO wip_config (column_name, max_limit) VALUES
  ('In Progress', 3),
  ('Code Review', 2);
