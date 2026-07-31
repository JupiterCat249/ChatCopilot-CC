const I18N = {
  zh: {
    // 导航
    nav_chat: "\u6D88\u606F",
    nav_prompts: "\u63D0\u793A\u8BCD",
    nav_settings: "\u8BBE\u7F6E",
    nav_memory: "\u8BB0\u5FC6",
    nav_debug: "\u65E5\u5FD7",
    nav_about: "\u5173\u4E8E",
    // 设置页 - AI服务
    settings: "\u8BBE\u7F6E",
    ai_service: "AI \u670D\u52A1",
    provider: "\u6A21\u578B",
    api_url: "API \u5730\u5740",
    model: "\u6A21\u578B",
    api_key: "API Key",
    enter_api_key: "\u8F93\u5165\u4F60\u7684 API Key",
    no_api_key: "\u8BF7\u8F93\u5165 API Key",
    billing_link: "\u67E5\u770B\u4ED8\u8D39\u4E0E\u989D\u5EA6 \u2192",
    // 设置页 - 通用
    general: "\u901A\u7528",
    language: "\u754C\u9762\u8BED\u8A00",
    notify_popup: "\u901A\u77E5\u5F39\u7A97",
    notify_sound: "\u901A\u77E5\u58F0\u97F3",
    // 设置页 - 按钮
    test_connection: "\u6D4B\u8BD5\u8FDE\u63A5",
    testing: "\u6D4B\u8BD5\u4E2D...",
    connection_ok: "\u8FDE\u63A5\u6210\u529F",
    connection_fail: "\u8FDE\u63A5\u5931\u8D25",
    reset_defaults: "\u6062\u590D\u9ED8\u8BA4\u53C2\u6570",
    verifying_key: "\u9A8C\u8BC1\u4E2D...",
    key_correct: "\u2705 Key \u6B63\u786E\uFF0C\u8FDE\u63A5\u6210\u529F",
    key_wrong: "\u274C Key \u9519\u8BEF\u6216\u8FDE\u63A5\u5931\u8D25",
    // 通用
    cancel: "\u53D6\u6D88",
    confirm: "\u786E\u8BA4",
    delete: "\u5220\u9664",
    edit: "\u7F16\u8F91",
    save: "\u4FDD\u5B58",
    close: "\u5173\u95ED",
    loading: "\u52A0\u8F7D\u4E2D...",
    no_more: "\u6CA1\u6709\u66F4\u591A\u4E86",
    load_more: "\u52A0\u8F7D\u66F4\u591A",
    // Toast
    file_unavailable: "\u6587\u4EF6\u6682\u4E0D\u53EF\u7528",
    drag_download_first: "\u8BF7\u5148\u4E0B\u8F7D\u6587\u4EF6\u518D\u62D6\u62FD",
    forward_id_missing: "\u65E0\u6CD5\u6253\u5F00\uFF1A\u7F3A\u5C11\u8F6C\u53D1ID",
    file_send_failed: "\u6587\u4EF6\u53D1\u9001\u5931\u8D25",
    poke_temp_not_support: "\u4E34\u65F6\u4F1A\u8BDD\u4E0D\u652F\u6301\u6233\u4E00\u6233",
    poke_failed: "\u6233\u4E00\u6233\u53D1\u9001\u5931\u8D25",
    poke_failed_napcat: "\u6233\u4E00\u6233\u53D1\u9001\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5NapCat\u8FDE\u63A5",
    added_to_queue: "\u5DF2\u6DFB\u52A0\u5230\u53D1\u9001\u961F\u5217",
    click_to_preview: "\u70B9\u51FB\u9884\u89C8\u56FE\u7247",
    recall_timeout: "\u8D85\u8FC72\u5206\u949F\uFF0C\u65E0\u6CD5\u64A4\u56DE",
    recalled: "\u6D88\u606F\u5DF2\u64A4\u56DE",
    recall_failed: "\u64A4\u56DE\u5931\u8D25",
    image_not_found: "\u672A\u627E\u5230\u56FE\u7247",
    image_url_not_found: "\u65E0\u6CD5\u83B7\u53D6\u56FE\u7247\u5730\u5740",
    added_to_favorites: "\u5DF2\u6DFB\u52A0\u5230\u8868\u60C5\u6536\u85CF",
    add_failed: "\u6DFB\u52A0\u5931\u8D25",
    download_before_copy: "\u8BF7\u5148\u4E0B\u8F7D\u6587\u4EF6\u518D\u590D\u5236",
    file_copied_paste: "\u5DF2\u590D\u5236\u6587\u4EF6\uFF0C\u53EF\u7C98\u8D34\u53D1\u9001",
    copy_failed: "\u590D\u5236\u5931\u8D25",
    copied: "\u5DF2\u590D\u5236",
    nothing_to_copy: "\u65E0\u53EF\u590D\u5236\u5185\u5BB9",
    forwarded_merge: "\u5DF2\u5408\u5E76\u8F6C\u53D1",
    forwarded: "\u5DF2\u8F6C\u53D1",
    forward_failed: "\u8F6C\u53D1\u5931\u8D25",
    no_forward_msg: "\u6CA1\u6709\u53EF\u8F6C\u53D1\u7684\u6D88\u606F",
    temp_conv_poke_error: "\u65E0\u6CD5\u53D1\u8D77\u4E34\u65F6\u4F1A\u8BDD\uFF1A\u9700\u8981\u4ECE\u7FA4\u6210\u5458\u6863\u6848\u8FDB\u5165",
    ai_settings_saved: "AI \u8BBE\u7F6E\u5DF2\u4FDD\u5B58",
    save_failed: "\u4FDD\u5B58\u5931\u8D25",
    get_text_failed: "\u65E0\u6CD5\u83B7\u53D6\u6D88\u606F\u6587\u672C",
    msg_disappeared: "\u6D88\u606F\u5DF2\u6D88\u5931",
    // 消息
    msg_recalled: "\u6D88\u606F\u5DF2\u64A4\u56DE",
    unsupported_msg: "\u6682\u4E0D\u652F\u6301\u663E\u793A\u7684\u6D88\u606F\u7C7B\u578B",
    reedit: "\u91CD\u65B0\u7F16\u8F91",
    reply: "\u56DE\u590D",
    forward: "\u8F6C\u53D1",
    forward_msg: "\u8F6C\u53D1\u6D88\u606F",
    poke: "\u6233\u4E00\u6233",
    recall: "\u64A4\u56DE",
    copy: "\u590D\u5236",
    add_face: "\u6DFB\u52A0\u5230\u8868\u60C5",
    forward_merge: "\u5408\u5E76\u8F6C\u53D1",
    // 会话
    pin: "\u7F6E\u9876",
    unpin: "\u53D6\u6D88\u7F6E\u9876",
    mute: "\u6D88\u606F\u514D\u6253\u6270",
    unmute: "\u5173\u95ED\u514D\u6253\u6270",
    // 通知按钮
    notify_all: "\u5168\u90E8\u901A\u77E5",
    notify_mute: "\u514D\u6253\u6270",
    notify_default: "\u9ED8\u8BA4\u901A\u77E5\uFF08@\u6211\u65F6\u63D0\u9192\uFF09",
    // 消息状态
    send_failed_retry: "\u53D1\u9001\u5931\u8D25\uFF0C\u70B9\u51FB\u91CD\u8BD5",
    // 加载/错误
    load_failed_retry: "\u52A0\u8F7D\u5931\u8D25\uFF0C\u70B9\u51FB\u91CD\u8BD5",
    load_failed: "\u52A0\u8F7D\u5931\u8D25",
    img_load_failed: "\u56FE\u7247\u52A0\u8F7D\u5931\u8D25",
    loading_reply: "\u52A0\u8F7D\u56DE\u590D\u4E2D...",
    // 多选/筛选
    select_mode: "\u591A\u9009",
    filter_conv: "\u7B5B\u9009\u4F1A\u8BDD",
    filter_all: "\u5168\u90E8",
    filter_private: "\u597D\u53CB",
    filter_group: "\u7FA4\u804A",
    selected: "\u5DF2\u9009",
    // 转发
    forward_to: "\u8F6C\u53D1\u7ED9",
    search_contact: "\u641C\u7D22\u8054\u7CFB\u4EBA/\u7FA4\u804A",
    confirm_forward: "\u786E\u8BA4\u8F6C\u53D1",
    send_hint: "Enter\u53D1\u9001 \xB7 Shift+Enter\u6362\u884C",
    // 右键/档案
    temp_conv_tip: "\u4E34\u65F6\u4F1A\u8BDD",
    about: "\u5173\u4E8E",
    help_docs: "\u67E5\u770B\u5E2E\u52A9\u6587\u6863",
    // 状态/档案
    temp_conv_label: "\uFF08\u4E34\u65F6\u4F1A\u8BDD\uFF09",
    status_unknown: "\u672A\u77E5",
    status_online: "\u5728\u7EBF",
    status_offline: "\u79BB\u7EBF",
    status_away: "\u79BB\u5F00",
    status_busy: "\u5FD9\u788C",
    status_dnd: "\u8BF7\u52FF\u6253\u6270",
    group_no: "\u7FA4\u53F7",
    members: "\u6210\u5458",
    muted: "\u7981\u8A00",
    group_notice: "\u7FA4\u516C\u544A",
    publisher: "\u53D1\u5E03\u8005",
    all_muted: "\u5168\u5458\u7981\u8A00",
    normal: "\u6B63\u5E38",
    member_count: " \u4F4D\u6210\u5458",
    search_member: "\u641C\u7D22\u6210\u5458",
    group_members_label: "\u7FA4\u6210\u5458",
    no_summary: "\u65E0\u6458\u8981",
    // 档案卡
    remark: "\u5907\u6CE8",
    qq_no: "QQ\u53F7",
    sex: "\u6027\u522B",
    age: "\u5E74\u9F84",
    level: "\u7B49\u7EA7",
    sign: "\u7B7E\u540D",
    qzone: "\u7A7A\u95F4",
    qzone_link: "QQ\u7A7A\u95F4",
    send_msg: "\u53D1\u6D88\u606F",
    start_temp_conv: "\u53D1\u8D77\u4E34\u65F6\u4F1A\u8BDD",
    sex_male: "\u7537",
    sex_female: "\u5973",
    // AI
    ai_memory: "\u8BB0\u5FC6\u7BA1\u7406",
    memory_desc: "AI \u4E3A\u6BCF\u4E2A\u5BF9\u8BDD\u7EF4\u62A4\u7684\u4E0A\u4E0B\u6587\u8BB0\u5FC6",
    no_memory: "\u6682\u65E0\u5BF9\u8BDD\u8BB0\u5FC6",
    // 记忆管理 - 三区
    user_memory: "\u7528\u6237\u8BB0\u5FC6",
    user_memory_global: "\u5168\u5C40 \xB7 \u6BCF\u6B21\u4E0A\u4F20\u7ED9 AI",
    contact_memory: "\u4F1A\u8BDD\u8BB0\u5FC6",
    you: "\u4F60",
    your_name: "\u4F60\u7684\u540D\u79F0",
    your_name_hint: "\u5982\u4F55\u79F0\u547C\uFF1F",
    background: "\u80CC\u666F",
    bg_hint: "\u4F60\u7684\u80CC\u666F\u7B80\u4ECB",
    goals: "\u76EE\u6807",
    goals_hint: "\u7528\u5206\u53F7\u5206\u9694\u591A\u4E2A\u76EE\u6807",
    preferences: "\u504F\u597D",
    prefs_hint: "\u7528\u5206\u53F7\u5206\u9694\u591A\u4E2A\u504F\u597D",
    perm_memory: "\u57FA\u7840\u4FE1\u606F",
    perm_memory_desc: "\u4EC5\u4F60\u53EF\u7F16\u8F91\uFF0CAI \u4E0D\u4FEE\u6539",
    no_user_memory: "\u6682\u65E0\u7528\u6237\u8BB0\u5FC6\uFF0C\u70B9\u51FB\u7F16\u8F91\u6DFB\u52A0",
    no_contact_memory: "\u6682\u65E0\u81EA\u52A8\u8BB0\u5FC6\uFF0C\u7B49 AI \u79EF\u7D2F\u6D88\u606F\u540E\u81EA\u52A8\u751F\u6210",
    view_details: "\u67E5\u770B\u8BE6\u60C5",
    collapse: "\u6536\u8D77",
    relationship: "关系",
    impression_label: "描述",
    desired_relation_label: "目标",
    rel_hint: "对方是谁？",
    impression_hint: "对方是一个什么样的人？",
    desired_relation_hint: "你想和对方建立什么样的关系？",
    select_contact_hint: "\u9009\u62E9\u5DE6\u4FA7\u8054\u7CFB\u4EBA\u67E5\u770B\u8BB0\u5FC6",
    go_to_conv: "\u67E5\u770B\u5BF9\u8BDD",
    saving: "\u4FDD\u5B58\u4E2D...",
    refresh_memory: "\u5237\u65B0\u8BB0\u5FC6",
    generating_memory: "\u751F\u6210\u8BB0\u5FC6\u4E2D...",
    memory_done: "\u8BB0\u5FC6\u751F\u6210\u5B8C\u6210",
    // 记忆系统新功能
    context_memory: "\u{1F4CB} \u4E0A\u4E0B\u6587\u8BB0\u5FC6",
    no_cached_msgs: "\u6682\u65E0\u7F13\u5B58\u7684\u6D88\u606F",
    cached_msgs_count: "\u5171\u7F13\u5B58 {n} \u6761\u6D88\u606F",
    enable_ai_memory_hint: "\u5F00\u542F\u804A\u5929\u680F\u4E0A\u65B9\u7684 AI \u8BB0\u5FC6\u5F00\u5173\u540E\uFF0C\u8FDB\u5165\u5BF9\u8BDD\u65F6\u4F1A\u81EA\u52A8\u540C\u6B65\u6D88\u606F",
    no_conv_selected: "\u8BF7\u5148\u9009\u62E9\u4E00\u4E2A\u5BF9\u8BDD",
    refreshing_memory: "\u6B63\u5728\u6574\u7406\u8BB0\u5FC6...",
    memory_updated: "\u8BB0\u5FC6\u6574\u7406\u5B8C\u6210",
    memory_not_enough: "\u6D88\u606F\u6570\u4E0D\u8DB3\uFF0C\u672A\u8FBE\u5230\u89E6\u53D1\u9608\u503C",
    memory_auto_updated: "\u5DF2\u81EA\u52A8\u6574\u7406\u8BB0\u5FC6",
    // 设置页记忆参数
    memory_settings: "\u8BB0\u5FC6\u8BBE\u7F6E",
    msg_cache_max: "\u4E0A\u4E0B\u6587\u5B58\u50A8\u6D88\u606F\u6761\u6570\u4E0A\u9650",
    memory_trigger_threshold: "\u89E6\u53D1\u8BB0\u5FC6\u6574\u7406\u7684\u6D88\u606F\u6761\u6570",
    memory_summary_count: "\u8BB0\u5FC6\u6574\u7406\u4E0A\u4F20\u6761\u6570",
    thinking: "\u601D\u8003\u4E2D...",
    analyzing: "\u5206\u6790\u4E2D...",
    me_label: "\u6211",
    other_label: "\u5BF9\u65B9",
    enter_text_first: "\u8BF7\u5148\u8F93\u5165\u8981\u8F6C\u8BD1\u7684\u6587\u5B57",
    delete_memory_confirm: "\u786E\u5B9A\u5220\u9664\u8BE5\u5BF9\u8BDD\u7684\u8BB0\u5FC6\uFF1F",
    copy_json: "\u590D\u5236JSON",
    no_desc: "\u65E0\u63CF\u8FF0",
    interpret: "\u610F\u56FE\u89E3\u8BFB",
    group_about: "简介",
    group_role_label: "定位",
    group_intention_label: "目标",
    group_about_hint: "这个群是做什么的？",
    group_role_hint: "你在群里是什么身份？",
    group_intention_hint: "你想在群里做什么？",
    conversation_interpret: "\u7406\u89E3\u5BF9\u8BDD",
    interpreting_conversation: "\u7406\u89E3\u4E2D...",
    cc_chat: "CC",
    cc_chat_desc: "\u4E0E CC \u72EC\u7ACB\u5BF9\u8BDD",
    cc_input_placeholder: "\u548C CC \u804A\u5929...",
    clear_agent_context: "\u6E05\u9664\u4E0A\u4E0B\u6587",
    consolidate_agent_memory: "\u6574\u7406\u8BB0\u5FC6",
    cc_chat_count: "CC \u5BF9\u8BDD\u4E0A\u4E0B\u6587\u6761\u6570",
    cc_chat_trigger: "CC \u5BF9\u8BDD\u8BB0\u5FC6\u6574\u7406\u89E6\u53D1\u9608\u503C",
    cc_chat_summary: "CC \u5BF9\u8BDD\u8BB0\u5FC6\u6574\u7406\u6761\u6570",
    include_qq_context: "\u8BFB\u53D6 QQ \u4E0A\u4E0B\u6587",
    refresh_contact_memory: "\u6574\u7406\u8BB0\u5FC6",
    clear_context_memory: "\u6E05\u9664\u8BB0\u5FC6",
    express_assist: "\u8868\u8FBE\u8F85\u52A9",
    translating: "\u8F6C\u8BD1\u4E2D...",
    click_to_apply: "\u70B9\u51FB\u5EFA\u8BAE\u66FF\u6362\u8F93\u5165\u6846\u5185\u5BB9",
    go_deeper: "\u53BB\u6DF1\u5165\u63A2\u8BA8 \u2192",
    // 日志
    debug_log: "AI \u65E5\u5FD7",
    clear_log: "\u6E05\u7A7A",
    no_debug_entries: "\u6682\u65E0\u65E5\u5FD7",
    // 提示词
    prompts: "\u63D0\u793A\u8BCD\u7BA1\u7406",
    prompts_desc: "\u7BA1\u7406 AI \u5404\u529F\u80FD\u8C03\u7528\u7684\u63D0\u793A\u8BCD\u6A21\u677F",
    placeholder_hint: "\u5360\u4F4D\u7B26\u8BF4\u660E",
    no_prompts: "\u6682\u65E0\u63D0\u793A\u8BCD\u6587\u4EF6",
    // 关于页
    about_intro: "AI\u539F\u751F\u7684\u7B80\u6613QQ\u804A\u5929\u5BA2\u6237\u7AEF",
    about_principle: "\u5411\u5BFC\u800C\u975E\u66FF\u4EE3",
    about_desc: "Chat Copilot \u662F\u4E00\u4E2A\u57FA\u4E8E NapCat (OneBot v11) \u7684 QQ \u804A\u5929\u5BA2\u6237\u7AEF",
    about_express: "\u8868\u8FBE\u8F6C\u8BD1",
    about_express_desc: "\u8C03\u6574\u8BED\u6C14\uFF0C\u5E2E\u4F60\u628A\u60F3\u8BF4\u7684\u8BDD\u8BF4\u5F97\u66F4\u5F97\u4F53",
    about_interpret: "\u610F\u56FE\u89E3\u8BFB",
    about_interpret_desc: "\u5206\u6790\u5BF9\u65B9\u6D88\u606F\u7684\u6F5C\u5728\u542B\u4E49",
    about_napcat_running: "\u786E\u4FDD NapCat Desktop \u5DF2\u542F\u52A8\u5E76\u767B\u5F55 QQ",
    about_napcat_enable: "NapCat \u9700\u5F00\u542F WebSocket \u670D\u52A1\u7AEF\uFF08\u7AEF\u53E3 3001\uFF09\u548C HTTP API\uFF08\u7AEF\u53E3 3000\uFF09",
    about_enable_self: "\u5EFA\u8BAE\u5F00\u542F reportSelfMessage \u4EE5\u663E\u793A\u81EA\u5DF1\u53D1\u9001\u7684\u6D88\u606F",
    about_start_backend: "\u542F\u52A8\u540E\u7AEF",
    about_start_backend_cmd: "\u5728 backend \u76EE\u5F55\u8FD0\u884C python start.py",
    about_open_browser: "\u6D4F\u89C8\u5668\u8BBF\u95EE",
    about_api_limit: "NapCat \u5386\u53F2\u6D88\u606F API \u6700\u591A\u62C9\u53D6\u7EA6 100 \u6761\uFF0C\u66F4\u65E9\u7684\u6D88\u606F\u65E0\u6CD5\u83B7\u53D6",
    about_poke_limit: "\u6233\u4E00\u6233\u6D88\u606F\u4EC5\u5728\u7A0B\u5E8F\u8FD0\u884C\u671F\u95F4\u63A5\u6536\uFF0C\u79BB\u7EBF\u671F\u95F4\u7684\u6233\u4E00\u6233\u65E0\u6CD5\u6062\u590D",
    about_forward_limit: "\u5408\u5E76\u8F6C\u53D1\u4E2D\u7684\u5185\u5C42\u8F6C\u53D1\u6D88\u606F\u65E0\u6CD5\u5C55\u5F00\uFF08NapCat \u534F\u8BAE\u9650\u5236\uFF09",
    about_forward_missing: "\u5408\u5E76\u8F6C\u53D1\u4E2D\u53EF\u80FD\u7F3A\u5C11\u81EA\u5DF1\u53D1\u9001\u7684\u6D88\u606F\uFF08NapCat API \u9650\u5236\uFF09",
    about_poke_compat: "\u7FA4\u804A\u6233\u4E00\u6233\u529F\u80FD\u9700\u8981 QQ \u7248\u672C\u4E0E NapCat \u517C\u5BB9",
    about_dev: "\u5F00\u53D1\u8005",
    about_design: "\u8BBE\u8BA1\u7406\u5FF5",
    // 消息标签
    msg: "\u6D88\u606F",
    // 回复条
    reply_prefix: "\u56DE\u590D: ",
    // 合并转发
    merged_forward: "\u5408\u5E76\u8F6C\u53D1\u6D88\u606F",
    click_to_expand: "\u70B9\u51FB\u5C55\u5F00",
    // 常用UI
    load_earlier: "\u52A0\u8F7D\u66F4\u65E9\u7684\u6D88\u606F",
    no_more_msg: "\u6CA1\u6709\u66F4\u591A\u6D88\u606F\u4E86",
    new_msg: "\u65B0\u6D88\u606F",
    at_you: "[@\u4F60]",
    unknown: "\u672A\u77E5",
    all_member: "\u5168\u4F53\u6210\u5458",
    yesterday: "\u6628\u5929",
    day_0: "\u5468\u65E5",
    day_1: "\u5468\u4E00",
    day_2: "\u5468\u4E8C",
    day_3: "\u5468\u4E09",
    day_4: "\u5468\u56DB",
    day_5: "\u5468\u4E94",
    day_6: "\u5468\u516D",
    img: "\u56FE\u7247",
    face: "\u8868\u60C5",
    file: "\u6587\u4EF6",
    voice: "\u8BED\u97F3",
    video: "\u89C6\u9891",
    card: "\u5361\u7247",
    mface: "\u8868\u60C5\u5305",
    collection: "\u5408\u96C6",
    no_fav_faces: "\u6682\u65E0\u6536\u85CF\u8868\u60C5",
    friends: "\u597D\u53CB",
    groups: "\u7FA4\u804A",
    no_contacts: "\u65E0\u8054\u7CFB\u4EBA",
    member_unit: " \u4F4D\u6210\u5458",
    del_memory: "\u5220\u9664\u8BB0\u5FC6",
    reply_msg: "\u56DE\u590D\u6D88\u606F",
    forward_empty: "\u8F6C\u53D1\u6D88\u606F\u4E3A\u7A7A",
    load_forward_failed: "\u52A0\u8F7D\u8F6C\u53D1\u6D88\u606F\u5931\u8D25",
    view_info: "\u67E5\u770B\u4FE1\u606F",
    conv_memory: "\u5BF9\u8BDD\u8BB0\u5FC6",
    custom_opt: "\u81EA\u5B9A\u4E49",
    copy_json: "\u590D\u5236JSON",
    qid_label: "QID",
    temp_conv_short: "\u4E34\u65F6",
    no_contacts_hint: "\u65E0\u8054\u7CFB\u4EBA",
    waiting_response: "\u7B49\u5F85\u54CD\u5E94...",
    // Toast/alert
    save_failed: "\u4FDD\u5B58\u5931\u8D25",
    load_failed: "\u52A0\u8F7D\u5931\u8D25",
    send_failed: "\u53D1\u9001\u5931\u8D25",
    network_err: "\u7F51\u7EDC\u9519\u8BEF",
    poke_failed_label: "\u6233\u4E00\u6233\u53D1\u9001\u5931\u8D25",
    // 撤回
    reedit_btn: "\u91CD\u65B0\u7F16\u8F91",
    self_profile: "\u4E2A\u4EBA\u4FE1\u606F",
    conn_status: "NapCat\u8FDE\u63A5\u72B6\u6001",
    close_btn: "\u5173\u95ED",
    emoji: "\u8868\u60C5",
    pick_file: "\u6587\u4EF6",
    pick_image: "\u56FE\u7247/GIF",
    ai_assist: "AI\u52A9\u624B",
    search_conv: "\u641C\u7D22"
  },
  en: {
    // Navigation
    nav_chat: "Chat",
    nav_prompts: "Prompts",
    nav_settings: "Settings",
    nav_memory: "Memory",
    nav_debug: "Logs",
    nav_about: "About",
    // Settings - AI Service
    settings: "Settings",
    ai_service: "AI Service",
    provider: "Model",
    api_url: "API URL",
    model: "Model",
    api_key: "API Key",
    enter_api_key: "Enter API Key",
    no_api_key: "Please enter API Key",
    billing_link: "View billing & usage \u2192",
    // Settings - General
    general: "General",
    language: "Interface Language",
    notify_popup: "Notification Popup",
    notify_sound: "Notification Sound",
    // Settings - Buttons
    test_connection: "Test Connection",
    testing: "Testing...",
    connection_ok: "Connection OK",
    connection_fail: "Connection Failed",
    reset_defaults: "Reset to Defaults",
    verifying_key: "Verifying...",
    key_correct: "\u2705 Key valid, connection OK",
    key_wrong: "\u274C Key invalid or connection failed",
    // General
    cancel: "Cancel",
    confirm: "Confirm",
    delete: "Delete",
    edit: "Edit",
    save: "Save",
    close: "Close",
    loading: "Loading...",
    no_more: "No more",
    load_more: "Load more",
    // Toast
    file_unavailable: "File unavailable",
    drag_download_first: "Download the file first",
    forward_id_missing: "Cannot open: missing forward ID",
    file_send_failed: "File send failed",
    poke_temp_not_support: "Poke not supported in temp conv",
    poke_failed: "Poke failed",
    poke_failed_napcat: "Poke failed, check NapCat connection",
    added_to_queue: "Added to send queue",
    click_to_preview: "Click to preview",
    recall_timeout: "Cannot recall after 2 minutes",
    recalled: "Message recalled",
    recall_failed: "Recall failed",
    image_not_found: "Image not found",
    image_url_not_found: "Cannot get image URL",
    added_to_favorites: "Added to favorites",
    add_failed: "Add failed",
    download_before_copy: "Download the file first to copy",
    file_copied_paste: "File copied, paste to send",
    copy_failed: "Copy failed",
    copied: "Copied",
    nothing_to_copy: "Nothing to copy",
    forwarded_merge: "Merged forwarded",
    forwarded: "Forwarded",
    forward_failed: "Forward failed",
    no_forward_msg: "No messages to forward",
    temp_conv_poke_error: "Cannot start temp conv: enter from group member profile",
    ai_settings_saved: "AI settings saved",
    save_failed: "Save failed",
    get_text_failed: "Cannot get message text",
    msg_disappeared: "Message no longer exists",
    // Messages
    msg_recalled: "Message Recalled",
    unsupported_msg: "Unsupported message type",
    reedit: "Re-edit",
    reply: "Reply",
    forward: "Forward",
    forward_msg: "Forwarded Message",
    poke: "Poke",
    recall: "Recall",
    copy: "Copy",
    add_face: "Add to Favorites",
    forward_merge: "Merge Forward",
    // Conversation
    pin: "Pin",
    unpin: "Unpin",
    mute: "Mute",
    unmute: "Unmute",
    // Notification button
    notify_all: "Notify All",
    notify_mute: "Mute",
    notify_default: "Default (@me only)",
    // Message status
    send_failed_retry: "Send failed, click to retry",
    // Load/Error
    load_failed_retry: "Load failed, click to retry",
    load_failed: "Load failed",
    img_load_failed: "Image failed to load",
    loading_reply: "Loading reply...",
    // Multi-select/Filter
    select_mode: "Select",
    filter_conv: "Filter",
    filter_all: "All",
    filter_private: "Private",
    filter_group: "Group",
    selected: "Selected",
    // Forward
    forward_to: "Forward to",
    search_contact: "Search contacts/groups",
    confirm_forward: "Confirm",
    send_hint: "Enter to send \xB7 Shift+Enter for newline",
    // Context menu/Profile
    temp_conv_tip: "Temp conv",
    about: "About",
    help_docs: "View help docs",
    // Status/Profile
    temp_conv_label: " (Temp)",
    status_unknown: "?",
    status_online: "On",
    status_offline: "Off",
    status_away: "Away",
    status_busy: "Bs",
    status_dnd: "DND",
    group_no: "Group ID",
    members: "Members",
    muted: "Muted",
    group_notice: "Group Notice",
    publisher: "Publisher",
    all_muted: "All Muted",
    normal: "Normal",
    member_count: " members",
    search_member: "Search members",
    group_members_label: "Group Members",
    no_summary: "No summary",
    // Profile card
    remark: "Remark",
    qq_no: "QQ",
    sex: "Gender",
    age: "Age",
    level: "Level",
    sign: "Signature",
    qzone: "Qzone",
    qzone_link: "Qzone",
    send_msg: "Send Message",
    start_temp_conv: "Start Temp Conv",
    sex_male: "Male",
    sex_female: "Female",
    // AI
    ai_memory: "Memory Manager",
    memory_desc: "AI context memory for each conversation",
    no_memory: "No memory yet",
    // Memory - Three Sections
    user_memory: "\u{1F9D1} User Memory",
    user_memory_global: "Global \xB7 Sent to AI every time",
    contact_memory: "\u{1F4AC} Contact Memory",
    you: "You",
    your_name: "Your Name",
    your_name_hint: "What should AI call you?",
    background: "Background",
    bg_hint: "Brief intro about yourself",
    goals: "Goals",
    goals_hint: "Separate multiple goals with ;",
    preferences: "Preferences",
    prefs_hint: "Separate with ;",
    perm_memory: "Basic Info",
    perm_memory_desc: "You only \xB7 AI does not modify",
    no_user_memory: "No user memory yet. Click Edit to add.",
    no_contact_memory: "No auto-memory yet. AI will generate after accumulating messages.",
    view_details: "View Details",
    collapse: "Collapse",
    relationship: "Relationship",
    impression_label: "Description",
    desired_relation_label: "Goal",
    rel_hint: "Who is this person?",
    impression_hint: "What kind of person are they?",
    desired_relation_hint: "What relationship do you want to build with them?",
    go_to_conv: "View Conversation",
    saving: "Saving...",
    refresh_memory: "Refresh Memory",
    generating_memory: "Generating memory...",
    memory_done: "Memory generated",
    // 记忆系统新功能
    context_memory: "\u{1F4CB} Context Memory",
    no_cached_msgs: "No cached messages yet",
    cached_msgs_count: "{n} messages cached",
    enable_ai_memory_hint: "Enable the AI memory toggle above the chat bar to auto-sync messages when entering a conversation",
    no_conv_selected: "Select a conversation first",
    refreshing_memory: "Refreshing memory...",
    memory_updated: "Memory updated",
    memory_not_enough: "Not enough messages to trigger memory update",
    memory_auto_updated: "Memory auto-updated",
    // 设置页记忆参数
    memory_settings: "Memory Settings",
    msg_cache_max: "Max cached messages",
    memory_trigger_threshold: "Trigger threshold for memory update",
    memory_summary_count: "Messages per memory summary",
    thinking: "Thinking...",
    analyzing: "Analyzing...",
    me_label: "Me",
    other_label: "Other",
    enter_text_first: "Enter text to translate first",
    delete_memory_confirm: "Delete this conversation memory?",
    copy_json: "Copy JSON",
    no_desc: "No description",
    forward_empty: "No messages to forward",
    load_forward_failed: "Failed to load forwarded message",
    view_info: "View Info",
    conv_memory: "Chat Memory",
    custom_opt: "Custom",
    qid_label: "QID",
    temp_conv_short: "Temp",
    no_contacts_hint: "No contacts",
    no_fav_faces: "No favorite emojis",
    friends: "Friends",
    groups: "Groups",
    no_contacts: "No contacts",
    waiting_response: "Waiting for response...",
    interpret: "Intent Analysis",
    group_about: "About",
    group_role_label: "Role",
    group_intention_label: "Goal",
    group_about_hint: "What is this group about?",
    group_role_hint: "What is your role in this group?",
    group_intention_hint: "What do you want to do in this group?",
    conversation_interpret: "Understand Conversation",
    interpreting_conversation: "Understanding...",
    cc_chat: "CC",
    cc_chat_desc: "Chat with CC",
    cc_input_placeholder: "Chat with CC...",
    clear_agent_context: "Clear Context",
    consolidate_agent_memory: "Consolidate Memory",
    cc_chat_count: "CC chat context count",
    cc_chat_trigger: "CC memory consolidate threshold",
    cc_chat_summary: "CC memory consolidate count",
    include_qq_context: "Include QQ context",
    refresh_contact_memory: "Organize memory",
    clear_context_memory: "Clear memory",
    express_assist: "Expression Assist",
    translating: "Translating...",
    click_to_apply: "Click suggestion to replace input",
    go_deeper: "Go deeper \u2192",
    // Debug
    debug_log: "AI Logs",
    clear_log: "Clear",
    no_debug_entries: "No logs yet",
    // Prompts
    prompts: "Prompt Management",
    prompts_desc: "Manage AI function prompt templates",
    placeholder_hint: "Placeholder Reference",
    no_prompts: "No prompt files",
    // About page
    about_intro: "AI-native simple QQ chat client",
    about_principle: "Guide not substitute",
    about_desc: "Chat Copilot is a QQ client based on NapCat (OneBot v11)",
    about_express: "Expression Assist",
    about_express_desc: "Adjust tone to help you communicate better",
    about_interpret: "Intent Analysis",
    about_interpret_desc: "Analyze the hidden meaning of messages",
    about_napcat_running: "Make sure NapCat Desktop is running and logged in to QQ",
    about_napcat_enable: "Enable WebSocket server (port 3001) and HTTP API (port 3000) in NapCat",
    about_enable_self: "Recommend enabling reportSelfMessage to show your own messages",
    about_start_backend: "Start backend",
    about_start_backend_cmd: "Run python start.py in the backend directory",
    about_open_browser: "Open in browser",
    about_api_limit: "NapCat history API can fetch ~100 messages max, older ones are unavailable",
    about_poke_limit: "Poke messages are only received while the program is running",
    about_forward_limit: "Nested forwarded messages in merged forwards cannot be expanded (NapCat protocol limit)",
    about_forward_missing: "Merged forwards may be missing your own sent messages (NapCat API limit)",
    about_poke_compat: "Group poke requires compatible QQ version with NapCat",
    about_dev: "Developer",
    about_design: "Design Philosophy",
    // Message label
    msg: "Message",
    // Reply bar
    reply_prefix: "Reply: ",
    // Merge forward
    merged_forward: "Merged Forward",
    click_to_expand: "Click to expand",
    // Re-edit
    reedit_btn: "Re-edit",
    self_profile: "Personal Info",
    conn_status: "NapCat Connection",
    close_btn: "Close",
    emoji: "Emoji",
    pick_file: "File",
    pick_image: "Image/GIF",
    ai_assist: "AI Assistant",
    search_conv: "Search"
  }
};
function t(key) {
  return I18N[_lang]?.[key] || I18N.zh[key] || key;
}
function setLang(lang) {
  _lang = lang;
  localStorage.setItem("cc_lang", lang);
  const activeNav = document.querySelector(".nav-btn.active");
  const page = activeNav?.dataset.page || "chat";
  if (page === "settings") showSettingsPage();
  if (page === "cc-chat") showAgentChatPage();
  updateI18nStaticTexts();
  var _setTitle = function(sel, key) { var el = document.querySelector(sel); if (el) el.title = t(key); };
  _setTitle('[data-page="chat"]', "nav_chat");
  _setTitle('[data-page="memory"]', "nav_memory");
  _setTitle('[data-page="cc-chat"]', "cc_chat");
  _setTitle('[data-page="settings"]', "nav_settings");
  _setTitle('[data-page="prompts"]', "nav_prompts");
  _setTitle('[data-page="debug"]', "nav_debug");
  _setTitle('[data-page="about"]', "nav_about");
}
function updateI18nStaticTexts() {
  document.querySelector('.filter-btn[data-filter="all"]').textContent = t("filter_all");
  document.querySelector('.filter-btn[data-filter="private"]').textContent = t("filter_private");
  document.querySelector('.filter-btn[data-filter="group"]').textContent = t("filter_group");
  document.getElementById("search-input").placeholder = t("search_conv");
  const msBar = document.getElementById("multi-select-bar");
  if (msBar) {
    msBar.querySelector('button[onclick="multiForward()"]').textContent = t("forward");
    msBar.querySelector('button[onclick="multiMergeForward()"]').textContent = t("forward_merge");
    msBar.querySelector('button[onclick="cancelMultiSelect()"]').textContent = t("cancel");
  }
  const ctxMenu = document.getElementById("msg-context-menu");
  if (ctxMenu) {
    ctxMenu.querySelectorAll(".ctx-item")[0].textContent = t("reply");
    ctxMenu.querySelectorAll(".ctx-item")[1].textContent = t("poke");
    ctxMenu.querySelectorAll(".ctx-item")[2].textContent = t("recall");
    ctxMenu.querySelectorAll(".ctx-item")[3].textContent = t("copy");
    ctxMenu.querySelectorAll(".ctx-item")[4].textContent = t("add_face");
    ctxMenu.querySelectorAll(".ctx-item")[5].textContent = t("forward");
    ctxMenu.querySelectorAll(".ctx-item")[6].textContent = t("select_mode");
    const interpretItem = ctxMenu.querySelector(".ctx-ai-item");
    if (interpretItem) interpretItem.textContent = t("interpret");
  }
  const fwdModal = document.getElementById("forward-modal");
  if (fwdModal) {
    fwdModal.querySelector(".modal-header span").textContent = t("forward_to");
    document.getElementById("forward-search").placeholder = t("search_contact");
    document.getElementById("forward-confirm-btn").textContent = t("confirm_forward");
  }
  const sendHint = document.getElementById("send-hint");
  if (sendHint) sendHint.textContent = t("send_hint");
  const replyBarText = document.getElementById("reply-bar-text");
  if (replyBarText && replyBarText.textContent.startsWith(t("reply"))) replyBarText.textContent = t("reply") + " ";
  document.querySelector('button[onclick="toggleFacePanel()"]').title = t("emoji") || "\u8868\u60C5";
  document.querySelector('button[onclick="sendPoke()"]').title = t("poke");
  document.querySelector('button[onclick="pickFile()"]').title = t("pick_file") || "\u6587\u4EF6";
  document.querySelector('button[onclick="pickImage()"]').title = t("pick_image") || "\u56FE\u7247/GIF";
  const vBtn = document.querySelector('[data-action="view-info"]');
  if (vBtn) vBtn.title = t("view_info");
  const mBtn = document.querySelector('[data-action="conv-memory"]');
  if (mBtn) mBtn.title = t("conv_memory");
  const nBtn = document.querySelector('[data-action="notify-all"]');
  if (nBtn) nBtn.title = t("notify_all");
  const avatar = document.getElementById("self-avatar");
  if (avatar) avatar.title = t("self_profile");
  const connStatus = document.getElementById("conn-status");
  if (connStatus) connStatus.title = t("conn_status");
  const agentClose = document.getElementById("agent-close-btn");
  if (agentClose) agentClose.title = t("close_btn");
  // agent header 按钮 tooltip
  const agentHeaderBtns = document.querySelectorAll("#agent-header .agent-header-btn");
  if (agentHeaderBtns.length >= 2) {
    agentHeaderBtns[0].title = t("refresh_contact_memory");
    agentHeaderBtns[1].title = t("clear_context_memory");
  }
  document.querySelectorAll(".conv-user-status").forEach((el) => {
    const dot = el.querySelector(".conv-status-dot");
    if (!dot) return;
    const cls = dot.className.replace("conv-status-dot", "").trim() || "offline";
    const statusMap = { online: 10, offline: 20, away: 30, busy: 40, dnd: 50 };
    const s = getUserStatusLabel(statusMap[cls] || 20);
    el.innerHTML = `<span class="conv-status-dot ${s.cls}"></span>${s.label}`;
  });
  const billingLink = document.getElementById("ai-billing-link");
  if (billingLink) billingLink.textContent = t("billing_link");
}
function getNotifyMode(key) {
  return convNotifyMode[key] || "default";
}
function setNotifyMode(key, mode) {
  if (mode === "default") delete convNotifyMode[key];
  else convNotifyMode[key] = mode;
}
function cycleNotifyMode(key) {
  const cur = getNotifyMode(key);
  const next = cur === "default" ? "all" : cur === "all" ? "mute" : "default";
  setNotifyMode(key, next);
  return next;
}
let drafts = {};
