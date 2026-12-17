use anyhow::{Context, Result, anyhow, bail};
use chrono::Local;
use clap::{Args, CommandFactory, Parser, Subcommand, ValueEnum};
use clap_complete::aot::{Shell, generate};
use gray_matter::Matter;
use gray_matter::engine::YAML;
use pinyin::ToPinyin;
use serde::{Deserialize, Serialize};
use skim::prelude::SkimItem;
use std::fs;
use std::io::{self, IsTerminal, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

const SLUG_RE: &str = r"^[a-z0-9]+(?:-[a-z0-9]+)*$";

#[derive(Parser, Debug)]
#[command(name = "blogctl", version, about = "管理博客文章的命令行工具")]
struct Cli {
    /// 文章根目录
    #[arg(
        long,
        global = true,
        default_value = "src/content/posts",
        value_name = "DIR"
    )]
    root: PathBuf,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand, Debug)]
enum Commands {
    /// 创建新文章
    New(NewArgs),
    /// 列出文章
    List(ListArgs),
    /// 选择并打开文章
    Edit(EditArgs),
    /// 显示文章元信息与正文
    Show(ShowArgs),
    /// 校验文章 frontmatter 与文件约定
    Check(CheckArgs),
    /// 汇总标签
    Tags(TagsArgs),
    /// 汇总系列
    Series(SeriesArgs),
    /// 输出 shell 补全脚本
    Completion(CompletionArgs),
}

#[derive(Args, Debug)]
struct NewArgs {
    /// 文章 slug（同时作为文件名）
    slug: String,
    /// 标题
    #[arg(long)]
    title: Option<String>,
    /// 描述
    #[arg(long)]
    description: Option<String>,
    /// 标签，格式 slug:name，可重复
    #[arg(long = "tag", value_name = "SLUG:NAME")]
    tags: Vec<String>,
    /// 系列，格式 id:title:order
    #[arg(long, value_name = "ID:TITLE:ORDER")]
    series: Option<String>,
    /// 使用 .mdx 扩展名
    #[arg(long)]
    mdx: bool,
    /// 覆盖已存在文件
    #[arg(long)]
    force: bool,
}

#[derive(Args, Debug)]
struct ListArgs {
    /// 按标签 slug 过滤
    #[arg(long, value_name = "SLUG")]
    tag: Option<String>,
    /// 按系列 id 过滤
    #[arg(long, value_name = "ID")]
    series: Option<String>,
    /// 以 JSON 输出
    #[arg(long)]
    json: bool,
}

#[derive(Args, Debug)]
struct EditArgs {
    /// 文章 slug；省略时交互选择
    slug: Option<String>,
    /// 指定编辑器（默认使用 $EDITOR）
    #[arg(long, value_name = "CMD")]
    editor: Option<String>,
}

#[derive(Args, Debug)]
struct ShowArgs {
    /// 文章 slug
    slug: String,
    /// 以 JSON 输出 frontmatter
    #[arg(long)]
    json: bool,
}

#[derive(Args, Debug)]
struct CheckArgs {
    /// 要检查的 slug；省略时检查全部
    slugs: Vec<String>,
    /// 以 JSON 输出结果
    #[arg(long)]
    json: bool,
}

#[derive(Args, Debug)]
struct TagsArgs {
    /// 以 JSON 输出
    #[arg(long)]
    json: bool,
}

#[derive(Args, Debug)]
struct SeriesArgs {
    /// 以 JSON 输出
    #[arg(long)]
    json: bool,
}

#[derive(Args, Debug)]
struct CompletionArgs {
    /// 生成补全脚本的 shell
    #[arg(value_enum)]
    shell: CompletionShell,
    /// 将补全注册到 pnpm/pn 命令上
    #[arg(long)]
    pnpm: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
enum CompletionShell {
    Bash,
    Fish,
    Zsh,
}

impl From<CompletionShell> for Shell {
    fn from(shell: CompletionShell) -> Self {
        match shell {
            CompletionShell::Bash => Self::Bash,
            CompletionShell::Fish => Self::Fish,
            CompletionShell::Zsh => Self::Zsh,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
struct Tag {
    slug: String,
    name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
struct Series {
    id: String,
    title: String,
    order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Frontmatter {
    title: String,
    description: String,
    published_at: String,
    reading_time: String,
    #[serde(default)]
    tags: Vec<Tag>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    series: Option<Series>,
}

#[derive(Debug, Clone, Serialize)]
struct PostEntry {
    slug: String,
    path: PathBuf,
    frontmatter: Frontmatter,
    body: String,
}

#[derive(Debug, Serialize)]
struct CheckIssue {
    path: String,
    message: String,
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    match run(cli) {
        Ok(code) => code,
        Err(err) => {
            eprintln!("blogctl: {err:#}");
            ExitCode::from(1)
        }
    }
}

fn run(cli: Cli) -> Result<ExitCode> {
    match cli.command {
        Commands::New(args) => cmd_new(&cli.root, args),
        Commands::List(args) => cmd_list(&cli.root, args),
        Commands::Edit(args) => cmd_edit(&cli.root, args),
        Commands::Show(args) => cmd_show(&cli.root, args),
        Commands::Check(args) => cmd_check(&cli.root, args),
        Commands::Tags(args) => cmd_tags(&cli.root, args),
        Commands::Series(args) => cmd_series(&cli.root, args),
        Commands::Completion(args) => cmd_completion(args),
    }
}

fn completion_script(shell: CompletionShell, pnpm: bool) -> String {
    let mut out = Vec::new();
    generate(Shell::from(shell), &mut Cli::command(), "blogctl", &mut out);
    let script = String::from_utf8(out).expect("completion script is UTF-8");
    if pnpm {
        pnpm_completion_script(shell, &script)
    } else {
        script
    }
}

fn cmd_completion(args: CompletionArgs) -> Result<ExitCode> {
    io::stdout().write_all(completion_script(args.shell, args.pnpm).as_bytes())?;
    Ok(ExitCode::SUCCESS)
}

const BASH_PNPM_COMPLETION: &str = r#"
_blogctl_for_pnpm() {
    local offset=2
    if [[ "${COMP_WORDS[1]:-}" == run && "${COMP_WORDS[2]:-}" == blogctl ]]; then
        offset=3
    elif [[ "${COMP_WORDS[1]:-}" != blogctl ]]; then
        _pnpm_completion "$@"
        return
    fi

    local current="${COMP_WORDS[COMP_CWORD]:-}"
    local -a words=(blogctl "${COMP_WORDS[@]:offset}")
    local -a COMP_WORDS=("${words[@]}")
    local COMP_CWORD=$((COMP_CWORD - offset + 1))
    _blogctl blogctl "$current" "${words[COMP_CWORD-1]}"
}
complete -F _blogctl_for_pnpm pnpm pn
"#;

const FISH_PNPM_COMPLETION: &str = r#"
pnpm completion fish | source
complete -C "pnpm " >/dev/null 2>&1

function __fish_blogctl_pnpm_is_active
    set -l tokens (commandline -opc)
    if test (count $tokens) -ge 2; and contains -- $tokens[1] pnpm pn; and test "$tokens[2]" = blogctl
        return 0
    end
    if test (count $tokens) -ge 3; and contains -- $tokens[1] pnpm pn; and test "$tokens[2]" = run; and test "$tokens[3]" = blogctl
        return 0
    end
    return 1
end

function __fish_blogctl_pnpm_active
    __fish_blogctl_pnpm_is_active
    or return 1
    if functions -q __pnpm_completion; and not functions -q __blogctl_orig_pnpm_completion
        functions -c __pnpm_completion __blogctl_orig_pnpm_completion
    end
    if functions -q __blogctl_orig_pnpm_completion
        function __pnpm_completion
            if __fish_blogctl_pnpm_is_active
                return 0
            end
            __blogctl_orig_pnpm_completion $argv
        end
    else
        function __pnpm_completion
            return 0
        end
    end
    return 0
end

function __fish_blogctl_needs_command
    set -l cmd (commandline -opc)
    set -l drop 1
    if test (count $cmd) -ge 2; and contains -- $cmd[1] pnpm pn; and test "$cmd[2]" = blogctl
        set drop 2
    else if test (count $cmd) -ge 3; and contains -- $cmd[1] pnpm pn; and test "$cmd[2]" = run; and test "$cmd[3]" = blogctl
        set drop 3
    end
    set -e cmd[1..$drop]
    argparse -s (__fish_blogctl_global_optspecs) -- $cmd 2>/dev/null
    or return
    if set -q argv[1]
        echo $argv[1]
        return 1
    end
    return 0
end
"#;

const ZSH_PNPM_COMPLETION: &str = r#"
_blogctl_for_pnpm() {
    local prefix="${words[CURRENT]:-}"
    if [[ "${words[2]:-}" == blogctl ]]; then
        local -a words=(blogctl "${words[@]:2}")
        local CURRENT=2
        local PREFIX="$prefix"
        _blogctl "$@"
        return
    fi
    if [[ "${words[2]:-}" == run && "${words[3]:-}" == blogctl ]]; then
        local -a words=(blogctl "${words[@]:3}")
        local CURRENT=2
        local PREFIX="$prefix"
        _blogctl "$@"
        return
    fi
    _pnpm_completion "$@"
}
compdef _blogctl_for_pnpm pnpm pn
"#;

fn pnpm_completion_script(shell: CompletionShell, script: &str) -> String {
    match shell {
        CompletionShell::Bash => format!("{script}{BASH_PNPM_COMPLETION}"),
        CompletionShell::Fish => {
            let mut out = String::from(script);
            out.push_str(FISH_PNPM_COMPLETION);
            for line in script.lines() {
                if let Some(rest) = line.strip_prefix("complete -c blogctl ") {
                    out.push_str(&format!(
                        "complete -c pnpm -n '__fish_blogctl_pnpm_active' {rest}\n"
                    ));
                    out.push_str(&format!(
                        "complete -c pn -n '__fish_blogctl_pnpm_active' {rest}\n"
                    ));
                }
            }
            out
        }
        CompletionShell::Zsh => format!("{script}{ZSH_PNPM_COMPLETION}"),
    }
}

fn cmd_new(root: &Path, args: NewArgs) -> Result<ExitCode> {
    let raw = args.slug;
    let slug = slug_from_input(&raw);
    validate_slug(&slug).with_context(|| format!("invalid slug '{}'", raw))?;
    if !root.exists() {
        fs::create_dir_all(root).with_context(|| format!("failed to create {}", root.display()))?;
    }
    let ext = if args.mdx { "mdx" } else { "md" };
    let path = root.join(format!("{}.{}", slug, ext));
    if path.exists() && !args.force {
        bail!("file already exists: {}", path.display());
    }

    let title = args.title.unwrap_or_else(|| default_title(&raw, &slug));
    let description = args
        .description
        .unwrap_or_else(|| "TODO: 补充文章描述".to_string());
    let published_at = Local::now().format("%Y-%m-%d").to_string();
    let reading_time = "1 分钟".to_string();
    let tags = args
        .tags
        .iter()
        .map(|t| parse_tag(t))
        .collect::<Result<Vec<_>>>()?;
    let series = args.series.as_deref().map(parse_series).transpose()?;

    for t in &tags {
        validate_slug(&t.slug).with_context(|| format!("invalid tag slug '{}'", t.slug))?;
    }
    if let Some(s) = &series {
        validate_slug(&s.id).with_context(|| format!("invalid series id '{}'", s.id))?;
        if s.order < 1 {
            bail!("series order must be a positive integer");
        }
    }

    let fm = Frontmatter {
        title,
        description,
        published_at,
        reading_time,
        tags,
        series,
    };
    let content = render_post(&fm, "\n在这里开始写作。\n");
    fs::write(&path, content).with_context(|| format!("failed to write {}", path.display()))?;
    println!("{}", path.display());
    eprintln!("blogctl: created; 请确认 publishedAt/readingTime 等元信息");
    Ok(ExitCode::SUCCESS)
}

fn cmd_list(root: &Path, args: ListArgs) -> Result<ExitCode> {
    let mut posts = load_posts(root)?;
    if let Some(tag) = &args.tag {
        posts.retain(|p| p.frontmatter.tags.iter().any(|t| &t.slug == tag));
    }
    if let Some(series) = &args.series {
        posts.retain(|p| {
            p.frontmatter
                .series
                .as_ref()
                .is_some_and(|s| &s.id == series)
        });
    }
    posts.sort_by(|a, b| {
        b.frontmatter
            .published_at
            .cmp(&a.frontmatter.published_at)
            .then_with(|| a.slug.cmp(&b.slug))
    });

    if args.json {
        let rows: Vec<_> = posts
            .iter()
            .map(|p| {
                serde_json::json!({
                    "slug": p.slug,
                    "title": p.frontmatter.title,
                    "publishedAt": p.frontmatter.published_at,
                    "readingTime": p.frontmatter.reading_time,
                    "tags": p.frontmatter.tags,
                    "series": p.frontmatter.series,
                    "path": p.path,
                })
            })
            .collect();
        println!("{}", serde_json::to_string_pretty(&rows)?);
        return Ok(ExitCode::SUCCESS);
    }

    for p in &posts {
        println!(
            "{}\t{}\t{}",
            p.frontmatter.published_at, p.slug, p.frontmatter.title
        );
    }
    Ok(ExitCode::SUCCESS)
}

fn cmd_show(root: &Path, args: ShowArgs) -> Result<ExitCode> {
    let post = load_post_by_slug(root, &args.slug)?;
    if args.json {
        let out = serde_json::json!({
            "slug": post.slug,
            "path": post.path,
            "frontmatter": post.frontmatter,
            "body": post.body,
        });
        println!("{}", serde_json::to_string_pretty(&out)?);
        return Ok(ExitCode::SUCCESS);
    }

    print_frontmatter(&post.frontmatter)?;
    println!();
    print!("{}", post.body);
    if !post.body.ends_with('\n') {
        println!();
    }
    Ok(ExitCode::SUCCESS)
}

fn cmd_edit(root: &Path, args: EditArgs) -> Result<ExitCode> {
    let post = if let Some(slug) = args.slug {
        load_post_by_slug(root, &slug)?
    } else {
        select_post_interactively(root)?
    };

    let editor = args
        .editor
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            std::env::var("EDITOR")
                .ok()
                .filter(|s| !s.trim().is_empty())
        })
        .ok_or_else(|| anyhow!("未设置编辑器：请设置 $EDITOR 或传入 --editor"))?;

    let status = Command::new(&editor)
        .arg(&post.path)
        .status()
        .with_context(|| format!("failed to launch editor '{editor}'"))?;
    if !status.success() {
        bail!("editor exited with status {status}");
    }
    Ok(ExitCode::SUCCESS)
}

fn cmd_check(root: &Path, args: CheckArgs) -> Result<ExitCode> {
    let mut issues: Vec<CheckIssue> = Vec::new();
    let posts = match collect_post_files(root) {
        Ok(v) => v,
        Err(e) => {
            issues.push(CheckIssue {
                path: root.display().to_string(),
                message: format!("{e:#}"),
            });
            vreport(&args, &issues)?;
            return Ok(ExitCode::from(1));
        }
    };

    let targets: Vec<PathBuf> = if args.slugs.is_empty() {
        posts
    } else {
        let mut out = Vec::new();
        for slug in &args.slugs {
            match find_post_file(root, slug) {
                Ok(p) => out.push(p),
                Err(e) => issues.push(CheckIssue {
                    path: root.join(slug).display().to_string(),
                    message: format!("{e:#}"),
                }),
            }
        }
        out
    };

    let mut loaded: Vec<PostEntry> = Vec::new();
    for path in targets {
        match read_post(&path) {
            Ok(post) => {
                let mut local = validate_post(&post);
                issues.append(&mut local);
                loaded.push(post);
            }
            Err(e) => issues.push(CheckIssue {
                path: path.display().to_string(),
                message: format!("{e:#}"),
            }),
        }
    }

    issues.extend(validate_series_orders(&loaded));

    vreport(&args, &issues)?;
    Ok(if issues.is_empty() {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    })
}

fn vreport(args: &CheckArgs, issues: &[CheckIssue]) -> Result<()> {
    if args.json {
        let ok = issues.is_empty();
        let out = serde_json::json!({"ok": ok, "issues": issues});
        println!("{}", serde_json::to_string_pretty(&out)?);
    } else {
        for issue in issues {
            println!("{}: {}", issue.path, issue.message);
        }
        if issues.is_empty() {
            println!("ok");
        } else {
            eprintln!("blogctl: {} issue(s) found", issues.len());
        }
    }
    Ok(())
}

fn cmd_tags(root: &Path, args: TagsArgs) -> Result<ExitCode> {
    let posts = load_posts(root)?;
    let mut map: std::collections::BTreeMap<String, (String, usize)> =
        std::collections::BTreeMap::new();
    let mut conflicts: Vec<String> = Vec::new();
    for p in &posts {
        for t in &p.frontmatter.tags {
            if let Some((name, count)) = map.get_mut(&t.slug) {
                if name != &t.name {
                    conflicts.push(format!(
                        "tag slug '{}' has conflicting names: '{}' vs '{}'",
                        t.slug, name, t.name
                    ));
                }
                *count += 1;
            } else {
                map.insert(t.slug.clone(), (t.name.clone(), 1));
            }
        }
    }
    if args.json {
        let rows: Vec<_> = map
            .iter()
            .map(|(slug, (name, count))| {
                serde_json::json!({"slug": slug, "name": name, "count": count})
            })
            .collect();
        println!(
            "{}",
            serde_json::to_string_pretty(
                &serde_json::json!({"tags": rows, "conflicts": conflicts})
            )?
        );
    } else {
        for (slug, (name, count)) in &map {
            println!("{slug}\t{name}\t{count}");
        }
        for c in &conflicts {
            eprintln!("warning: {c}");
        }
    }
    Ok(ExitCode::SUCCESS)
}

fn cmd_series(root: &Path, args: SeriesArgs) -> Result<ExitCode> {
    let posts = load_posts(root)?;
    let mut map: std::collections::BTreeMap<String, (String, Vec<(i64, String)>)> =
        std::collections::BTreeMap::new();
    let mut conflicts: Vec<String> = Vec::new();
    for p in &posts {
        if let Some(s) = &p.frontmatter.series {
            let entry = map
                .entry(s.id.clone())
                .or_insert_with(|| (s.title.clone(), Vec::new()));
            if entry.0 != s.title {
                conflicts.push(format!(
                    "series id '{}' has conflicting titles: '{}' vs '{}'",
                    s.id, entry.0, s.title
                ));
            }
            entry.1.push((s.order, p.slug.clone()));
        }
    }
    for (_, (_, items)) in map.iter_mut() {
        items.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    }

    if args.json {
        let rows: Vec<_> = map
            .iter()
            .map(|(id, (title, items))| {
                let items: Vec<_> = items
                    .iter()
                    .map(|(order, slug)| serde_json::json!({"order": order, "slug": slug}))
                    .collect();
                serde_json::json!({"id": id, "title": title, "items": items})
            })
            .collect();
        println!(
            "{}",
            serde_json::to_string_pretty(
                &serde_json::json!({"series": rows, "conflicts": conflicts})
            )?
        );
    } else {
        for (id, (title, items)) in &map {
            let list = items
                .iter()
                .map(|(order, slug)| format!("#{order}:{slug}"))
                .collect::<Vec<_>>()
                .join(", ");
            println!("{id}\t{title}\t{list}");
        }
        for c in &conflicts {
            eprintln!("warning: {c}");
        }
    }
    Ok(ExitCode::SUCCESS)
}

fn collect_post_files(root: &Path) -> Result<Vec<PathBuf>> {
    if !root.exists() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entry in fs::read_dir(root).with_context(|| format!("failed to read {}", root.display()))? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(ext) = path.extension().and_then(|s| s.to_str()) else {
            continue;
        };
        if ext == "md" || ext == "mdx" {
            out.push(path);
        }
    }
    out.sort();
    Ok(out)
}

fn read_post(path: &Path) -> Result<PostEntry> {
    let raw =
        fs::read_to_string(path).with_context(|| format!("failed to read {}", path.display()))?;
    let matter = Matter::<YAML>::new();
    let parsed = matter
        .parse::<Frontmatter>(&raw)
        .map_err(|e| anyhow!("failed to parse frontmatter: {e}"))?;
    let fm = parsed
        .data
        .ok_or_else(|| anyhow!("missing YAML frontmatter"))?;
    let slug = file_slug(path)?;
    Ok(PostEntry {
        slug,
        path: path.to_path_buf(),
        frontmatter: fm,
        body: parsed.content,
    })
}

fn load_posts(root: &Path) -> Result<Vec<PostEntry>> {
    let files = collect_post_files(root)?;
    let mut posts = Vec::with_capacity(files.len());
    for path in files {
        posts.push(read_post(&path)?);
    }
    Ok(posts)
}

fn load_post_by_slug(root: &Path, slug: &str) -> Result<PostEntry> {
    let path = find_post_file(root, slug)?;
    read_post(&path)
}

fn find_post_file(root: &Path, slug: &str) -> Result<PathBuf> {
    // 1) exact slug match
    if validate_slug(slug).is_ok() {
        let md = root.join(format!("{slug}.md"));
        let mdx = root.join(format!("{slug}.mdx"));
        match (md.exists(), mdx.exists()) {
            (true, false) => return Ok(md),
            (false, true) => return Ok(mdx),
            (true, true) => bail!("ambiguous post slug '{slug}': both .md and .mdx exist"),
            (false, false) => {}
        }
    }

    // 2) non-ASCII input: try pinyin-derived slug
    let derived = slug_from_input(slug);
    if derived != slug && validate_slug(&derived).is_ok() {
        let md = root.join(format!("{derived}.md"));
        let mdx = root.join(format!("{derived}.mdx"));
        match (md.exists(), mdx.exists()) {
            (true, false) => return Ok(md),
            (false, true) => return Ok(mdx),
            (true, true) => {
                bail!("ambiguous post slug '{derived}': both .md and .mdx exist")
            }
            (false, false) => {}
        }
    }

    // 3) title match (supports Chinese input)
    if let Some(path) = find_post_by_title(root, slug)? {
        return Ok(path);
    }

    if validate_slug(slug).is_err() && validate_slug(&derived).is_err() {
        bail!("invalid slug '{}'", slug);
    }
    bail!("post not found: {slug}")
}

fn find_post_by_title(root: &Path, query: &str) -> Result<Option<PathBuf>> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(None);
    }
    let q_lower = q.to_lowercase();
    let mut matches: Vec<PathBuf> = Vec::new();
    for path in collect_post_files(root)? {
        let post = match read_post(&path) {
            Ok(p) => p,
            Err(_) => continue,
        };
        let title = post.frontmatter.title.trim();
        if title == q || title.to_lowercase() == q_lower {
            matches.push(path);
        }
    }
    match matches.len() {
        0 => Ok(None),
        1 => Ok(Some(matches.remove(0))),
        _ => bail!("ambiguous post title '{}': multiple posts match", query),
    }
}

fn file_slug(path: &Path) -> Result<String> {
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or_else(|| anyhow!("invalid file name: {}", path.display()))?;
    Ok(stem.to_string())
}

fn validate_slug(slug: &str) -> Result<()> {
    let ok = !slug.is_empty()
        && slug
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && slug
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        && !slug.contains("--")
        && !slug.ends_with('-');
    if ok {
        Ok(())
    } else {
        bail!("slug must match {SLUG_RE}")
    }
}

fn validate_post(post: &PostEntry) -> Vec<CheckIssue> {
    let mut issues = Vec::new();
    let path = post.path.display().to_string();
    let mut issue = |message: String| {
        issues.push(CheckIssue {
            path: path.clone(),
            message,
        });
    };
    if let Err(e) = validate_slug(&post.slug) {
        issue(format!("file slug: {e:#}"));
    }
    if post.frontmatter.title.trim().is_empty() {
        issue("title must not be empty".into());
    }
    if post.frontmatter.description.trim().is_empty() {
        issue("description must not be empty".into());
    }
    if post.frontmatter.reading_time.trim().is_empty() {
        issue("readingTime must not be empty".into());
    }
    if chrono::NaiveDate::parse_from_str(post.frontmatter.published_at.trim(), "%Y-%m-%d").is_err()
        && chrono::DateTime::parse_from_rfc3339(post.frontmatter.published_at.trim()).is_err()
    {
        issue(format!(
            "publishedAt is not a valid date: {}",
            post.frontmatter.published_at
        ));
    }
    let mut seen_tags = std::collections::BTreeSet::new();
    for t in &post.frontmatter.tags {
        if let Err(e) = validate_slug(&t.slug) {
            issue(format!("tag slug '{}': {e:#}", t.slug));
        }
        if t.name.trim().is_empty() {
            issue(format!("tag '{}' name must not be empty", t.slug));
        }
        if !seen_tags.insert(t.slug.clone()) {
            issue(format!("duplicate tag slug '{}'", t.slug));
        }
    }
    if let Some(s) = &post.frontmatter.series {
        if let Err(e) = validate_slug(&s.id) {
            issue(format!("series id '{}': {e:#}", s.id));
        }
        if s.title.trim().is_empty() {
            issue("series title must not be empty".into());
        }
        if s.order < 1 {
            issue(format!("series order must be positive, got {}", s.order));
        }
    }
    issues
}

fn validate_series_orders(posts: &[PostEntry]) -> Vec<CheckIssue> {
    let mut by_series: std::collections::BTreeMap<String, Vec<(i64, String)>> =
        std::collections::BTreeMap::new();
    for p in posts {
        if let Some(s) = &p.frontmatter.series {
            by_series
                .entry(s.id.clone())
                .or_default()
                .push((s.order, p.slug.clone()));
        }
    }
    let mut issues = Vec::new();
    for (id, items) in by_series {
        let mut seen: std::collections::BTreeMap<i64, String> = std::collections::BTreeMap::new();
        for (order, slug) in items {
            if let Some(prev) = seen.get(&order) {
                issues.push(CheckIssue {
                    path: id.clone(),
                    message: format!(
                        "duplicate series order {order} used by '{prev}' and '{slug}'"
                    ),
                });
            } else {
                seen.insert(order, slug);
            }
        }
    }
    issues
}

fn parse_tag(raw: &str) -> Result<Tag> {
    let (slug, name) = raw
        .split_once(':')
        .ok_or_else(|| anyhow!("invalid tag '{}': expected slug:name", raw))?;
    let slug = slug.trim().to_string();
    let name = name.trim().to_string();
    if slug.is_empty() || name.is_empty() {
        bail!("invalid tag '{}': expected slug:name", raw);
    }
    Ok(Tag { slug, name })
}

fn parse_series(raw: &str) -> Result<Series> {
    let parts: Vec<&str> = raw.splitn(3, ':').collect();
    if parts.len() != 3 {
        bail!("invalid series '{}': expected id:title:order", raw);
    }
    let id = parts[0].trim().to_string();
    let title = parts[1].trim().to_string();
    let order: i64 = parts[2].trim().parse().map_err(|_| {
        anyhow!(
            "invalid series order '{}': expected positive integer",
            parts[2]
        )
    })?;
    if id.is_empty() || title.is_empty() {
        bail!("invalid series '{}': expected id:title:order", raw);
    }
    Ok(Series { id, title, order })
}

fn humanize_slug(slug: &str) -> String {
    slug.split('-')
        .filter(|s| !s.is_empty())
        .map(|s| {
            let mut chars = s.chars();
            chars.next().map_or_else(String::new, |c| {
                c.to_uppercase().collect::<String>() + chars.as_str()
            })
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Convert user input into a post slug.
/// - ASCII input is returned as-is (validated later).
/// - Input containing non-ASCII (e.g. Chinese) is transliterated to pinyin;
///   digits/ASCII letters are preserved (lowercased), other chars become separators.
fn slug_from_input(input: &str) -> String {
    if input.is_ascii() {
        return input.to_string();
    }
    let mut out = String::new();
    let mut prev_sep = true;
    let mut prev_was_pinyin = false;
    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() {
            if prev_was_pinyin && !prev_sep && !out.is_empty() {
                out.push('-');
            }
            out.push(ch.to_ascii_lowercase());
            prev_sep = false;
            prev_was_pinyin = false;
            continue;
        }
        if let Some(py) = ch.to_pinyin() {
            if !prev_sep && !out.is_empty() {
                out.push('-');
            }
            out.push_str(py.plain());
            prev_sep = false;
            prev_was_pinyin = true;
            continue;
        }
        // separator for spaces/punctuation/other non-han non-ascii
        if !prev_sep && !out.is_empty() {
            out.push('-');
            prev_sep = true;
        }
        prev_was_pinyin = false;
    }
    while out.ends_with('-') {
        out.pop();
    }
    // collapse repeated dashes
    let mut collapsed = String::with_capacity(out.len());
    let mut last_dash = false;
    for ch in out.chars() {
        if ch == '-' {
            if !last_dash {
                collapsed.push(ch);
            }
            last_dash = true;
        } else {
            collapsed.push(ch);
            last_dash = false;
        }
    }
    collapsed
}

fn contains_cjk(input: &str) -> bool {
    input.chars().any(|c| {
        ('\u{4E00}'..='\u{9FFF}').contains(&c)
            || ('\u{3400}'..='\u{4DBF}').contains(&c)
            || ('\u{F900}'..='\u{FAFF}').contains(&c)
    })
}

fn default_title(raw: &str, slug: &str) -> String {
    if contains_cjk(raw) || (!raw.is_ascii() && raw.trim() != slug) {
        raw.trim().to_string()
    } else {
        humanize_slug(slug)
    }
}

fn render_post(fm: &Frontmatter, body: &str) -> String {
    let mut out = String::from("---\n");
    out.push_str(&serde_yaml::to_string(fm).expect("serialize frontmatter"));
    out.push_str("---\n");
    out.push_str(body);
    if !out.ends_with('\n') {
        out.push('\n');
    }
    out
}

fn print_frontmatter(fm: &Frontmatter) -> Result<()> {
    let mut stdout = io::stdout().lock();
    write!(stdout, "{}", serde_yaml::to_string(fm)?)?;
    Ok(())
}

fn select_post_interactively(root: &Path) -> Result<PostEntry> {
    use skim::prelude::*;
    let posts = load_posts(root)?;
    if posts.is_empty() {
        bail!("no posts found in {}", root.display());
    }
    if !io::stdin().is_terminal() {
        bail!(
            "no slug provided and stdin is not a terminal; pass a slug or use --editor with a slug"
        );
    }

    let options = SkimOptionsBuilder::default()
        .height("50%".to_string())
        .multi(false)
        .prompt("post> ".to_string())
        .build()
        .map_err(|e| anyhow!("{e}"))?;

    let (tx, rx): (SkimItemSender, SkimItemReceiver) = unbounded();
    for p in &posts {
        let text = format!(
            "{}\t{}\t{}",
            p.frontmatter.published_at, p.slug, p.frontmatter.title
        );
        let _ = tx.send(vec![std::sync::Arc::new(PostSkimItem {
            text,
            slug: p.slug.clone(),
        }) as std::sync::Arc<dyn SkimItem>]);
    }
    drop(tx);

    let output = Skim::run_with(options, Some(rx)).map_err(|e| anyhow!("skim failed: {e}"))?;
    if output.is_abort {
        bail!("selection aborted");
    }
    let selected = output
        .selected_items
        .first()
        .ok_or_else(|| anyhow!("no post selected"))?;
    let slug = selected
        .as_any()
        .downcast_ref::<PostSkimItem>()
        .map(|i| i.slug.clone())
        .ok_or_else(|| anyhow!("invalid selection"))?;
    load_post_by_slug(root, &slug)
}

#[derive(Clone)]
struct PostSkimItem {
    text: String,
    slug: String,
}

impl SkimItem for PostSkimItem {
    fn text(&self) -> std::borrow::Cow<'_, str> {
        std::borrow::Cow::Borrowed(&self.text)
    }
    fn output(&self) -> std::borrow::Cow<'_, str> {
        std::borrow::Cow::Borrowed(&self.slug)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn completion_subcommand_accepts_only_supported_shells() {
        for (name, expected) in [
            ("bash", CompletionShell::Bash),
            ("fish", CompletionShell::Fish),
            ("zsh", CompletionShell::Zsh),
        ] {
            let cli = Cli::try_parse_from(["blogctl", "completion", name]).unwrap();
            match cli.command {
                Commands::Completion(args) => assert_eq!(args.shell, expected),
                other => panic!("unexpected command: {other:?}"),
            }
        }
        assert!(Cli::try_parse_from(["blogctl", "completion", "elvish"]).is_err());
    }

    #[test]
    fn completion_scripts_register_blogctl() {
        assert!(completion_script(CompletionShell::Bash, false).contains("_blogctl"));
        assert!(completion_script(CompletionShell::Fish, false).contains("complete -c blogctl"));
        assert!(completion_script(CompletionShell::Zsh, false).contains("#compdef blogctl"));
    }

    #[test]
    fn pnpm_completion_scripts_hook_pnpm() {
        let cli = Cli::try_parse_from(["blogctl", "completion", "bash", "--pnpm"]).unwrap();
        match cli.command {
            Commands::Completion(args) => assert!(args.pnpm),
            other => panic!("unexpected command: {other:?}"),
        }

        assert!(
            completion_script(CompletionShell::Bash, true)
                .contains("complete -F _blogctl_for_pnpm pnpm pn")
        );
        let fish = completion_script(CompletionShell::Fish, true);
        assert!(fish.contains("__fish_blogctl_pnpm_active"));
        assert!(fish.contains("complete -c pnpm -n '__fish_blogctl_pnpm_active'"));
        assert!(fish.contains("complete -C \"pnpm \""));
        assert!(
            completion_script(CompletionShell::Zsh, true)
                .contains("compdef _blogctl_for_pnpm pnpm pn")
        );
    }

    fn sample_post() -> PostEntry {
        PostEntry {
            slug: "hello-world".into(),
            path: PathBuf::from("src/content/posts/hello-world.md"),
            frontmatter: Frontmatter {
                title: "Hello".into(),
                description: "Desc".into(),
                published_at: "2026-12-16".into(),
                reading_time: "1 分钟".into(),
                tags: vec![Tag {
                    slug: "rust".into(),
                    name: "Rust".into(),
                }],
                series: Some(Series {
                    id: "dev".into(),
                    title: "Dev".into(),
                    order: 1,
                }),
            },
            body: "body".into(),
        }
    }

    #[test]
    fn validates_slug() {
        assert!(validate_slug("hello-world").is_ok());
        assert!(validate_slug("a").is_ok());
        assert!(validate_slug("Hello").is_err());
        assert!(validate_slug("-bad").is_err());
        assert!(validate_slug("bad-").is_err());
        assert!(validate_slug("bad--slug").is_err());
        assert!(validate_slug("bad_slug").is_err());
        assert!(validate_slug("").is_err());
    }

    #[test]
    fn parses_tag_and_series() {
        let t = parse_tag("rust:Rust").unwrap();
        assert_eq!(t.slug, "rust");
        assert_eq!(t.name, "Rust");
        assert!(parse_tag("nope").is_err());

        let s = parse_series("quiet-reading:安静阅读:2").unwrap();
        assert_eq!(s.id, "quiet-reading");
        assert_eq!(s.title, "安静阅读");
        assert_eq!(s.order, 2);
        assert!(parse_series("bad").is_err());
    }

    #[test]
    fn validates_post_rules() {
        let mut p = sample_post();
        assert!(validate_post(&p).is_empty());

        p.frontmatter.title = " ".into();
        p.frontmatter.published_at = "not-a-date".into();
        p.frontmatter.tags.push(Tag {
            slug: "Bad".into(),
            name: "".into(),
        });
        let issues = validate_post(&p);
        assert!(issues.iter().any(|i| i.message.contains("title")));
        assert!(issues.iter().any(|i| i.message.contains("publishedAt")));
        assert!(issues.iter().any(|i| i.message.contains("tag slug")));
    }

    #[test]
    fn detects_duplicate_series_order() {
        let mut a = sample_post();
        let mut b = sample_post();
        b.slug = "second".into();
        b.path = PathBuf::from("src/content/posts/second.md");
        b.frontmatter.series.as_mut().unwrap().order = 1; // duplicate
        let issues = validate_series_orders(&[a.clone(), b]);
        assert!(
            issues
                .iter()
                .any(|i| i.message.contains("duplicate series order"))
        );
        a.frontmatter.series.as_mut().unwrap().order = 2;
        assert!(validate_series_orders(&[a]).is_empty());
    }

    #[test]
    fn renders_frontmatter() {
        let fm = sample_post().frontmatter;
        let out = render_post(&fm, "body\n");
        assert!(out.starts_with("---\n"));
        assert!(out.contains("title: Hello"));
        assert!(out.contains("publishedAt:"));
        assert!(out.contains("tags:"));
        assert!(out.ends_with("body\n"));
    }

    #[test]
    fn humanizes_slug() {
        assert_eq!(humanize_slug("hello-world"), "Hello World");
        assert_eq!(humanize_slug("a"), "A");
    }

    #[test]
    fn slug_from_input_handles_chinese_and_mixed() {
        assert_eq!(slug_from_input("你好世界"), "ni-hao-shi-jie");
        assert_eq!(slug_from_input("Rust编程"), "rust-bian-cheng");
        assert_eq!(slug_from_input("hello-world"), "hello-world");
        assert_eq!(slug_from_input("Hello World"), "Hello World"); // ascii passed through
        // mixed: ASCII letters/numbers around CJK are preserved (lowercased) with dash boundaries
        assert_eq!(slug_from_input("My 新Post 2"), "my-xin-post-2");
        // empty after conversion
        assert!(slug_from_input("。。。").is_empty());
    }

    #[test]
    fn default_title_preserves_chinese() {
        assert_eq!(default_title("你好世界", "ni-hao-shi-jie"), "你好世界");
        assert_eq!(default_title("Rust编程", "rust-bian-cheng"), "Rust编程");
        assert_eq!(default_title("hello-world", "hello-world"), "Hello World");
    }

    #[test]
    fn resolves_post_by_title() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("posts");
        std::fs::create_dir_all(&root).unwrap();
        let mut post = sample_post().frontmatter;
        post.title = "你好世界".into();
        std::fs::write(root.join("ni-hao-shi-jie.md"), render_post(&post, "body\n")).unwrap();

        let found = find_post_file(&root, "你好世界").unwrap();
        assert!(found.ends_with("ni-hao-shi-jie.md"));

        let found2 = find_post_file(&root, "ni-hao-shi-jie").unwrap();
        assert!(found2.ends_with("ni-hao-shi-jie.md"));
    }
}
